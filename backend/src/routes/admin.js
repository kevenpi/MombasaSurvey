'use strict';
const express = require('express');
const { z } = require('zod');
const ah = require('../middleware/asyncHandler');
const { authenticate, requireRole } = require('../middleware/auth');
const { AppError } = require('../services/errors');
const { query, withTransaction } = require('../db/pool');
const config = require('../config');
const privacy = require('../services/privacy');
const scoring = require('../services/scoring');
const { computeAndStoreQuarter } = require('../services/scoreRepository');
const { toCsv, parseCsv } = require('../services/csv');
const { sendBulk } = require('../services/sms');
const { audit } = require('../services/audit');
const { getActiveCycle } = require('../services/anonymizer');
const { openCycle, refreshEligibleCounts } = require('../services/cycles');
const { scopeFilter } = require('../services/scope');
const defs = require('../services/definitions');

const router = express.Router();
router.use(authenticate);

const adminOnly = requireRole('county_admin');
const dashboardRoles = requireRole('county_admin', 'schmt_inspector');

async function resolveCycle(req) {
  if (req.query.cycleId) {
    const { rows } = await query('SELECT * FROM survey_cycles WHERE id = $1', [Number(req.query.cycleId)]);
    if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Cycle not found.');
    return rows[0];
  }
  const c = await getActiveCycle();
  if (!c) throw new AppError(404, 'NO_ACTIVE_CYCLE', 'No active survey cycle.');
  return c;
}

const currentQuarter = () => scoring.quarterOf(new Date());

// ------------------------------------------------------------------ KPIs
router.get('/summary', dashboardRoles, ah(async (req, res) => {
  const cycle = await getActiveCycle();
  const scope = scopeFilter(req.user);
  const quarter = (req.query.quarter && String(req.query.quarter)) || currentQuarter();

  const turnout = (await query(
    `SELECT count(*) FILTER (WHERE s.active)::int AS eligible,
            count(*) FILTER (WHERE s.active AND s.has_submitted)::int AS submitted
       FROM eligible_staff s JOIN facilities f ON f.id = s.facility_id WHERE ${scope.sql}`, scope.params
  )).rows[0];
  const responses = cycle ? (await query(
    `SELECT count(*)::int AS n FROM survey_responses r JOIN facilities f ON f.id = r.facility_id
      WHERE r.cycle_id = $${scope.params.length + 1} AND ${scope.sql}`, [...scope.params, cycle.id]
  )).rows[0].n : 0;
  const flags = (await query(
    `SELECT count(*) FILTER (WHERE ff.status = 'reported')::int AS awaiting_verification,
            count(*) FILTER (WHERE ff.status = 'verified')::int AS verified_open
       FROM fairness_flags ff JOIN facilities f ON f.id = ff.facility_id WHERE ${scope.sql}`, scope.params
  )).rows[0];
  const patients = (await query(
    `SELECT count(*)::int AS n FROM patient_feedback p JOIN facilities f ON f.id = p.facility_id
      WHERE p.submitted_at >= date_trunc('month', now()) AND ${scope.sql}`, scope.params
  )).rows[0].n;
  const top = (await query(
    `SELECT DISTINCT ON (qs.peer_tier) qs.peer_tier AS "peerTier", f.name AS "facilityName", qs.total_score AS "totalScore", qs.award
       FROM quarterly_scores qs JOIN facilities f ON f.id = qs.facility_id
      WHERE qs.quarter = $${scope.params.length + 1} AND ${scope.sql}
      ORDER BY qs.peer_tier, (qs.award = 'top_scoring') DESC NULLS LAST, qs.total_score DESC`,
    [...scope.params, quarter]
  )).rows;

  res.json({
    cycle: cycle ? { id: cycle.id, name: cycle.name, quarter: cycle.quarter } : null,
    quarter,
    totalResponses: responses,
    eligibleStaff: turnout.eligible,
    submittedStaff: turnout.submitted,
    countyTurnoutPct: turnout.eligible ? Math.round((turnout.submitted / turnout.eligible) * 1000) / 10 : 0,
    openSafetyFlags: flags.awaiting_verification + flags.verified_open,
    flagsAwaitingVerification: flags.awaiting_verification,
    patientResponsesThisMonth: patients,
    topByTier: top,
  });
}));

// ------------------------------------------------------------------ live turnout tracker
router.get('/turnout', dashboardRoles, ah(async (req, res) => {
  const scope = scopeFilter(req.user);
  const { rows } = await query(
    `SELECT f.id AS "facilityId", f.name AS "facilityName", f.sub_county AS "subCounty", f.peer_tier AS "peerTier",
            count(s.id) FILTER (WHERE s.active)::int AS eligible,
            count(s.id) FILTER (WHERE s.active AND s.has_submitted)::int AS submitted
       FROM facilities f LEFT JOIN eligible_staff s ON s.facility_id = f.id
      WHERE f.active AND ${scope.sql}
      GROUP BY f.id ORDER BY f.name`, scope.params
  );
  res.json({
    facilities: rows.map((r) => ({
      ...r,
      turnoutPct: r.eligible ? Math.round((r.submitted / r.eligible) * 1000) / 10 : 0,
      meetsThreshold: r.eligible > 0 && r.submitted / r.eligible >= scoring.RUBRIC.MIN_TURNOUT,
    })),
  });
}));

// ------------------------------------------------------------------ non-responders CSV (no answers)
router.get('/non-responders.csv', adminOnly, ah(async (req, res) => {
  const params = [];
  let where = 's.active AND NOT s.has_submitted';
  if (req.query.facilityId) { params.push(Number(req.query.facilityId)); where += ` AND s.facility_id = $${params.length}`; }
  const { rows } = await query(
    `SELECT s.payroll_no, s.full_name, s.phone, f.name AS facility, f.sub_county, s.cadre
       FROM eligible_staff s JOIN facilities f ON f.id = s.facility_id
      WHERE ${where} ORDER BY f.name, s.full_name`, params
  );
  await audit(req.user.id, 'export_non_responders', { count: rows.length, facilityId: req.query.facilityId || null });
  const csv = toCsv([
    { key: 'payroll_no', label: 'Payroll No' }, { key: 'full_name', label: 'Name' }, { key: 'phone', label: 'Phone' },
    { key: 'facility', label: 'Facility' }, { key: 'sub_county', label: 'Sub-County' }, { key: 'cadre', label: 'Cadre' },
  ], rows);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="non-responders-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.set('Cache-Control', 'no-store');
  res.send(csv);
}));

// ------------------------------------------------------------------ SMS invites & reminders
const smsSchema = z.object({ facilityId: z.number().int().positive().optional(), dryRun: z.boolean().optional() });

function surveyMessage(kind) {
  const link = `${config.publicAppUrl}/survey`;
  return kind === 'invite'
    ? `Mombasa County Health: Share your views in the anonymous staff survey. Use your P/No at ${link} . Maoni yako ni siri.`
    : `Mombasa County Health: Reminder - the anonymous staff survey closes soon. ${link} . Kumbusho: jaza dodoso kabla halijafungwa.`;
}

async function smsTargets(onlyNonResponders, facilityId) {
  const params = [];
  let where = 'active AND phone IS NOT NULL';
  if (onlyNonResponders) where += ' AND NOT has_submitted';
  if (facilityId) { params.push(facilityId); where += ` AND facility_id = $${params.length}`; }
  return (await query(`SELECT phone FROM eligible_staff WHERE ${where}`, params)).rows.map((r) => r.phone);
}

async function sendSms(req, res, kind) {
  const body = smsSchema.safeParse(req.body || {});
  if (!body.success) throw new AppError(400, 'VALIDATION', 'Invalid request.');
  const phones = await smsTargets(kind === 'reminder', body.data.facilityId);
  const message = surveyMessage(kind);
  if (body.data.dryRun) return res.json({ dryRun: true, recipients: phones.length, message });
  const result = await sendBulk(phones, message, kind);
  await audit(req.user.id, `sms_${kind}`, { recipients: result.attempted, facilityId: body.data.facilityId || null });
  return res.json({ attempted: result.attempted, invalidNumbers: result.invalidNumbers, message });
}

router.post('/sms/invites', adminOnly, ah((req, res) => sendSms(req, res, 'invite')));
router.post('/sms/reminders', adminOnly, ah((req, res) => sendSms(req, res, 'reminder')));

// ------------------------------------------------------------------ analytics (privacy-masked)
router.get('/analytics/cadre', dashboardRoles, ah(async (req, res) => {
  const cycle = await resolveCycle(req);
  const scope = scopeFilter(req.user, 2);
  const { rows } = await query(
    `SELECT f.id AS facility_id, f.name, f.peer_tier, r.cadre, count(*)::int AS n,
            avg(r.teamwork_score)::float AS teamwork
       FROM survey_responses r JOIN facilities f ON f.id = r.facility_id
      WHERE r.cycle_id = $1 AND ${scope.sql}
      GROUP BY f.id, r.cadre ORDER BY f.name`, [cycle.id, ...scope.params]
  );
  const byFacility = new Map();
  for (const r of rows) {
    if (!byFacility.has(r.facility_id)) {
      byFacility.set(r.facility_id, { facilityId: r.facility_id, facilityName: r.name, peerTier: r.peer_tier, totalResponses: 0, cadreBreakdown: {} });
    }
    const f = byFacility.get(r.facility_id);
    f.totalResponses += r.n;
    f.cadreBreakdown[r.cadre] = { responses: r.n, teamworkAvg: Math.round(r.teamwork * 100) / 100 };
  }
  const facilities = privacy.maskFacilities([...byFacility.values()]);

  // County-level cadre totals with small-cell suppression as well.
  const county = {};
  for (const r of rows) county[r.cadre] = (county[r.cadre] || 0) + r.n;
  const countyBreakdown = Object.fromEntries(defs.cadreKeys.map((k) => {
    const n = county[k] || 0;
    return [k, n > 0 && n < config.privacyMinResponses ? { masked: true } : { responses: n }];
  }));

  res.json({ cycleId: cycle.id, threshold: config.privacyMinResponses, facilities, countyBreakdown });
}));

router.get('/analytics/bottlenecks', dashboardRoles, ah(async (req, res) => {
  const cycle = await resolveCycle(req);
  const scope = scopeFilter(req.user, 2);
  const count = async (col) => (await query(
    `SELECT x AS key, count(*)::int AS n FROM survey_responses r JOIN facilities f ON f.id = r.facility_id,
            unnest(r.${col}) AS x WHERE r.cycle_id = $1 AND ${scope.sql} GROUP BY x ORDER BY n DESC`,
    [cycle.id, ...scope.params]
  )).rows;
  res.json({
    bottlenecks: await count('bottlenecks'),
    delayPoints: await count('delay_points'),
    motivators: await count('motivators'),
    distrustFactors: await count('distrust_factors'),
  });
}));

router.get('/analytics/comments', dashboardRoles, ah(async (req, res) => {
  const cycle = await resolveCycle(req);
  const scope = scopeFilter(req.user, 2);
  const counts = (await query(
    `SELECT r.facility_id, count(*)::int AS n FROM survey_responses r JOIN facilities f ON f.id = r.facility_id
      WHERE r.cycle_id = $1 AND ${scope.sql} GROUP BY r.facility_id`, [cycle.id, ...scope.params]
  )).rows;
  const countMap = new Map(counts.map((c) => [c.facility_id, c.n]));
  // Deliberately no cadre/tenure columns next to free text.
  const raw = (await query(
    `SELECT r.facility_id AS "facilityId", f.name AS "facilityName", r.service_comment AS "serviceComment", r.bottleneck_other AS "bottleneckOther", r.delay_other AS "delayOther",
            r.safety_comment AS "safetyComment", r.final_advice AS "finalAdvice"
       FROM survey_responses r JOIN facilities f ON f.id = r.facility_id
      WHERE r.cycle_id = $1 AND ${scope.sql}
        AND (r.delay_other IS NOT NULL OR r.bottleneck_other IS NOT NULL OR r.service_comment IS NOT NULL OR r.safety_comment IS NOT NULL OR r.final_advice IS NOT NULL)
      ORDER BY random() LIMIT 300`, [cycle.id, ...scope.params]
  )).rows;
  const comments = privacy.filterComments(raw, countMap);
  res.json({ comments, hiddenForPrivacy: raw.length - comments.length });
}));

// ------------------------------------------------------------------ scores & leaderboard
router.get('/scores', dashboardRoles, ah(async (req, res) => {
  const quarter = (req.query.quarter && String(req.query.quarter)) || currentQuarter();
  if (!/^\d{4}-Q[1-4]$/.test(quarter)) throw new AppError(400, 'VALIDATION', 'quarter must look like 2026-Q4');
  let { rows } = await query('SELECT 1 FROM quarterly_scores WHERE quarter = $1 LIMIT 1', [quarter]);
  if (!rows.length) await computeAndStoreQuarter(quarter);
  const scope = scopeFilter(req.user, 2);
  rows = (await query(
    `SELECT qs.*, f.name AS facility_name, f.sub_county FROM quarterly_scores qs JOIN facilities f ON f.id = qs.facility_id
      WHERE qs.quarter = $1 AND ${scope.sql} ORDER BY qs.peer_tier, qs.tier_rank`, [quarter, ...scope.params]
  )).rows;
  res.json({
    quarter,
    rubric: scoring.RUBRIC,
    scores: rows.map((r) => ({
      facilityId: r.facility_id, facilityName: r.facility_name, subCounty: r.sub_county, peerTier: r.peer_tier,
      tierRank: r.tier_rank,
      components: {
        patientRating: r.patient_rating_pts, complaintWait: r.complaint_wait_pts, ipc: r.ipc_pts,
        equipment: r.equipment_pts, safetyReporting: r.safety_reporting_pts, teamwork: r.teamwork_pts, turnout: r.turnout_pts,
      },
      sections: {
        customerService: scoring.r2(r.patient_rating_pts + r.complaint_wait_pts),
        patientSafety: scoring.r2(r.ipc_pts + r.equipment_pts + r.safety_reporting_pts),
        teamworkTurnout: scoring.r2(r.teamwork_pts + r.turnout_pts),
      },
      base: r.base_score, improvementPct: r.improvement_pct, bonus: r.improved_bonus, total: r.total_score,
      turnoutRate: r.turnout_rate, patientResponses: r.patient_responses, minMonthlyPatient: r.min_monthly_patient,
      eligible: r.eligible, ineligibleReasons: r.ineligible_reasons, lockedOut: r.locked_out, award: r.award,
      notes: r.notes, computedAt: r.computed_at,
    })),
  });
}));

router.post('/scores/compute', adminOnly, ah(async (req, res) => {
  const body = z.object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/).optional() }).safeParse(req.body || {});
  if (!body.success) throw new AppError(400, 'VALIDATION', 'quarter must look like 2026-Q4');
  const quarter = body.data.quarter || currentQuarter();
  const results = await computeAndStoreQuarter(quarter);
  await audit(req.user.id, 'scores_computed', { quarter, facilities: results.length });
  res.json({ quarter, facilities: results.length, awards: results.filter((r) => r.award).map((r) => ({ facilityId: r.facilityId, facilityName: r.facilityName, peerTier: r.peerTier, award: r.award, total: r.total })) });
}));

router.get('/certificate/:facilityId', dashboardRoles, ah(async (req, res) => {
  const quarter = (req.query.quarter && String(req.query.quarter)) || currentQuarter();
  const { rows } = await query(
    `SELECT qs.*, f.name, f.sub_county, f.kephl_level FROM quarterly_scores qs JOIN facilities f ON f.id = qs.facility_id
      WHERE qs.facility_id = $1 AND qs.quarter = $2`, [Number(req.params.facilityId), quarter]
  );
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No score for this facility and quarter.');
  const r = rows[0];
  res.json({
    facilityName: r.name, subCounty: r.sub_county, level: r.kephl_level, peerTier: r.peer_tier, quarter,
    total: r.total_score, tierRank: r.tier_rank, award: r.award, bonus: r.improved_bonus, improvementPct: r.improvement_pct,
  });
}));

// ------------------------------------------------------------------ peer nominations
router.get('/nominations', dashboardRoles, ah(async (req, res) => {
  const cycle = await resolveCycle(req);
  const scope = scopeFilter(req.user, 2);
  const params = [cycle.id, ...scope.params];
  let extra = '';
  if (req.query.category) { params.push(String(req.query.category)); extra += ` AND n.category = $${params.length}`; }
  if (req.query.facilityId) { params.push(Number(req.query.facilityId)); extra += ` AND n.facility_id = $${params.length}`; }
  if (req.query.tier) { params.push(Number(req.query.tier)); extra += ` AND f.peer_tier = $${params.length}`; }
  const { rows } = await query(
    `SELECT n.id, n.facility_id AS "facilityId", f.name AS "facilityName", f.peer_tier AS "peerTier",
            n.nominee_name AS "nomineeName", n.nominee_role AS "nomineeRole", n.category, n.reason
       FROM peer_nominations n JOIN facilities f ON f.id = n.facility_id
      WHERE n.cycle_id = $1 AND ${scope.sql}${extra} ORDER BY f.name, n.nominee_name`, params
  );
  // Group repeated nominations of the same person at the same facility.
  const grouped = new Map();
  for (const r of rows) {
    const key = `${r.facilityId}|${r.nomineeName.toLowerCase().replace(/\s+/g, ' ')}|${r.category}`;
    if (!grouped.has(key)) grouped.set(key, { ...r, votes: 0, reasons: [] });
    const g = grouped.get(key);
    g.votes += 1;
    if (g.reasons.length < 5) g.reasons.push(r.reason);
  }
  res.json({ nominations: [...grouped.values()].map(({ reason, id, ...g }) => g).sort((a, b) => b.votes - a.votes) });
}));

// ------------------------------------------------------------------ cycles & staff whitelist
router.get('/cycles', dashboardRoles, ah(async (_req, res) => {
  const { rows } = await query('SELECT id, name, quarter, opens_on AS "opensOn", closes_on AS "closesOn", is_active AS "isActive" FROM survey_cycles ORDER BY quarter DESC');
  res.json({ cycles: rows });
}));

router.post('/cycles', adminOnly, ah(async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(3).max(80),
    quarter: z.string().regex(/^\d{4}-Q[1-4]$/),
    opensOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    closesOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }).safeParse(req.body);
  if (!body.success) throw new AppError(400, 'VALIDATION', 'Invalid cycle details.');
  const cycle = await openCycle(body.data);
  await audit(req.user.id, 'cycle_opened', { cycleId: cycle.id, quarter: cycle.quarter });
  res.status(201).json({ cycle });
}));

router.post('/staff/import', adminOnly, express.text({ type: ['text/csv', 'text/plain'], limit: '5mb' }), ah(async (req, res) => {
  const text = typeof req.body === 'string' ? req.body : (req.body && req.body.csv);
  if (!text) throw new AppError(400, 'VALIDATION', 'Send CSV text with header: payroll_no,national_id,full_name,phone,facility_code,cadre');
  const records = parseCsv(text);
  const facilities = new Map((await query('SELECT id, code FROM facilities')).rows.map((f) => [f.code.toUpperCase(), f.id]));
  const errors = [];
  const valid = [];
  records.forEach((r, i) => {
    const fid = facilities.get(String(r.facility_code || '').toUpperCase());
    if (!r.payroll_no || !r.full_name || !fid || !defs.cadreKeys.includes(r.cadre)) {
      errors.push({ line: i + 2, reason: 'Missing payroll_no/full_name, unknown facility_code or cadre' });
    } else valid.push({ ...r, facility_id: fid });
  });
  const replace = req.query.mode === 'replace';
  const result = await withTransaction(async (client) => {
    let upserted = 0;
    for (const r of valid) {
      await client.query(
        `INSERT INTO eligible_staff (payroll_no, national_id, full_name, phone, facility_id, cadre, active)
         VALUES (upper($1), NULLIF($2,''), $3, NULLIF($4,''), $5, $6, TRUE)
         ON CONFLICT (payroll_no) DO UPDATE SET national_id = EXCLUDED.national_id, full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone, facility_id = EXCLUDED.facility_id, cadre = EXCLUDED.cadre, active = TRUE`,
        [r.payroll_no, r.national_id, r.full_name, r.phone, r.facility_id, r.cadre]
      );
      upserted += 1;
    }
    let deactivated = 0;
    if (replace && valid.length) {
      const out = await client.query('UPDATE eligible_staff SET active = FALSE WHERE active AND NOT (upper(payroll_no) = ANY($1::text[]))',
        [valid.map((r) => r.payroll_no.toUpperCase())]);
      deactivated = out.rowCount;
    }
    const cycle = (await client.query('SELECT id FROM survey_cycles WHERE is_active')).rows[0];
    if (cycle) await refreshEligibleCounts(client, cycle.id);
    return { upserted, deactivated };
  });
  await audit(req.user.id, 'staff_import', { ...result, errors: errors.length });
  res.json({ ...result, errors });
}));

module.exports = router;
