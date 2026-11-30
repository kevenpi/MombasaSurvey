'use strict';
/**
 * Staff verification & anonymised submission engine (Module A).
 *
 * Flow (single DB transaction):
 *   1. Look up the identifier (P/No or National ID) in eligible_staff, row-locked.
 *   2. Reject if inactive / already submitted for the active cycle.
 *   3. identity_hash = HMAC-SHA256(IDENTITY_PEPPER, cycleId + ':' + canonical P/No)
 *      -> INSERT into submission_receipts (PK blocks duplicates even if flags are tampered with).
 *   4. eligible_staff.has_submitted = true; cycle_turnout.submitted_count += 1.
 *   5. INSERT the answers into survey_responses using an explicit column allow-list.
 *      No P/No, National ID, name, phone, IP, user-agent, or precise timestamp is written.
 * The identifier only ever lives in request memory and is never logged.
 */
const crypto = require('crypto');
const config = require('../config');
const defs = require('./definitions');
const { AppError } = require('./errors');
const { withTransaction, query } = require('../db/pool');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function identityHash(cycleId, payrollNo, pepper = config.identityPepper) {
  return crypto.createHmac('sha256', pepper).update(`${cycleId}:${payrollNo.toUpperCase()}`).digest('hex');
}

function normaliseIdentifier(identifier) {
  return String(identifier || '').trim().toUpperCase();
}

async function getActiveCycle(client = { query }) {
  const { rows } = await client.query('SELECT * FROM survey_cycles WHERE is_active LIMIT 1');
  return rows[0] || null;
}

async function findStaff(client, identifier, lock = false) {
  const id = normaliseIdentifier(identifier);
  const { rows } = await client.query(
    `SELECT s.id, s.payroll_no, s.active, s.has_submitted, s.facility_id,
            f.name AS facility_name, f.kephl_level
       FROM eligible_staff s JOIN facilities f ON f.id = s.facility_id
      WHERE upper(s.payroll_no) = $1 OR s.national_id = $1
      LIMIT 1 ${lock ? 'FOR UPDATE OF s' : ''}`,
    [id]
  );
  return rows[0] || null;
}

/** Pre-check used by the "Start survey" screen. Returns no answers and stores nothing. */
async function verifyStaff(identifier) {
  const cycle = await getActiveCycle();
  if (!cycle) throw new AppError(423, 'NO_ACTIVE_CYCLE', 'No survey cycle is open right now.');
  const staff = await findStaff({ query }, identifier);
  if (!staff || !staff.active) {
    throw new AppError(404, 'NOT_ELIGIBLE', 'This number is not on the active county staff list.');
  }
  if (staff.has_submitted) {
    throw new AppError(409, 'ALREADY_SUBMITTED', 'A survey has already been submitted for this number in this cycle.');
  }
  return {
    eligible: true,
    cycle: { id: cycle.id, name: cycle.name, quarter: cycle.quarter, closesOn: cycle.closes_on },
    // Prefill hints only (the staff member can change them in the form).
    facilityHint: { id: staff.facility_id, name: staff.facility_name, level: `L${staff.kephl_level}` },
  };
}

function averageOf(obj) {
  const vals = Object.values(obj);
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
}

/** Build the anonymous row from validated answers ONLY (explicit allow-list). */
function buildAnonymousResponse(answers, cycleId) {
  return {
    cycle_id: cycleId,
    facility_id: answers.facilityId,
    facility_level: answers.facilityLevel,
    cadre: answers.cadre,
    tenure: answers.tenure,
    bottlenecks: answers.bottlenecks,
    bottleneck_other: answers.bottlenecks.includes('other') ? answers.bottleneckOther || null : null,
    delay_points: answers.delayPoints,
    delay_other: answers.delayPoints.includes('other') ? answers.delayOther || null : null,
    customer_service: answers.customerService,
    teamwork: answers.teamwork,
    service_comment: answers.serviceComment,
    safety_frequency: answers.safetyFrequency,
    safety_culture: answers.safetyCulture,
    reports_made: defs.reportsValue[answers.reportsMade],
    safety_comment: answers.safetyComment,
    motivators: answers.motivators,
    team_split: answers.teamSplit,
    tier_fairness: answers.tierFairness,
    metrics: answers.metrics,
    distrust_factors: answers.distrust,
    final_advice: answers.finalAdvice,
    teamwork_score: averageOf(answers.teamwork),
    language: answers.language,
  };
}

const RESPONSE_COLUMNS = [
  'cycle_id', 'facility_id', 'facility_level', 'cadre', 'tenure', 'bottlenecks', 'bottleneck_other', 'delay_points', 'delay_other',
  'customer_service', 'teamwork', 'service_comment', 'safety_frequency', 'safety_culture',
  'reports_made', 'safety_comment', 'motivators', 'team_split', 'tier_fairness', 'metrics',
  'distrust_factors', 'final_advice', 'teamwork_score', 'language',
];

/**
 * Submit a staff survey. `submission` = { identifier, answers, clientSubmissionId? } already validated.
 * Returns { status: 'accepted' } or throws AppError (404/409/423/400).
 */
async function submitStaffSurvey(submission, { submittedOn } = {}) {
  const { identifier, answers, clientSubmissionId } = submission;
  return withTransaction(async (client) => {
    const idemHash = clientSubmissionId ? sha256(`staff:${clientSubmissionId}`) : null;
    if (idemHash) {
      const prior = await client.query('SELECT outcome FROM sync_idempotency WHERE key_hash = $1', [idemHash]);
      if (prior.rows[0]) return { status: 'accepted', replay: true };
    }

    const cycle = await getActiveCycle(client);
    if (!cycle) throw new AppError(423, 'NO_ACTIVE_CYCLE', 'No survey cycle is open right now.');

    const staff = await findStaff(client, identifier, true);
    if (!staff || !staff.active) {
      throw new AppError(404, 'NOT_ELIGIBLE', 'This number is not on the active county staff list.');
    }
    if (staff.has_submitted) {
      throw new AppError(409, 'ALREADY_SUBMITTED', 'A survey has already been submitted for this number in this cycle.');
    }

    const facility = await client.query('SELECT id FROM facilities WHERE id = $1 AND active', [answers.facilityId]);
    if (!facility.rows[0]) throw new AppError(400, 'INVALID_FACILITY', 'Unknown facility.');

    const hash = identityHash(cycle.id, staff.payroll_no);
    const receipt = await client.query(
      `INSERT INTO submission_receipts (cycle_id, identity_hash) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING identity_hash`,
      [cycle.id, hash]
    );
    if (!receipt.rows[0]) {
      throw new AppError(409, 'ALREADY_SUBMITTED', 'A survey has already been submitted for this number in this cycle.');
    }

    await client.query('UPDATE eligible_staff SET has_submitted = TRUE WHERE id = $1', [staff.id]);
    await client.query(
      `INSERT INTO cycle_turnout (cycle_id, facility_id, eligible_count, submitted_count)
       VALUES ($1, $2, 0, 1)
       ON CONFLICT (cycle_id, facility_id) DO UPDATE SET submitted_count = cycle_turnout.submitted_count + 1`,
      [cycle.id, staff.facility_id]
    );

    // ---- From here on nothing identifying is used. ----
    const row = buildAnonymousResponse(answers, cycle.id);
    const cols = [...RESPONSE_COLUMNS];
    const values = cols.map((c) => {
      const v = row[c];
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v;
    });
    if (submittedOn) { cols.push('submitted_on'); values.push(submittedOn); }
    await client.query(
      `INSERT INTO survey_responses (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
      values
    );

    if (answers.nomination) {
      const n = answers.nomination;
      await client.query(
        `INSERT INTO peer_nominations (cycle_id, facility_id, nominee_name, nominee_role, category, reason${submittedOn ? ', submitted_on' : ''})
         VALUES ($1, $2, $3, $4, $5, $6${submittedOn ? ', $7' : ''})`,
        [cycle.id, answers.facilityId, n.name, n.role, defs.nomineeRoleGroup[n.role], n.reason, ...(submittedOn ? [submittedOn] : [])]
      );
    }

    if (idemHash) {
      await client.query('INSERT INTO sync_idempotency (key_hash, outcome) VALUES ($1, $2)', [idemHash, 'accepted']);
    }
    return { status: 'accepted' };
  });
}

module.exports = {
  verifyStaff, submitStaffSurvey, identityHash, buildAnonymousResponse, getActiveCycle,
  RESPONSE_COLUMNS, sha256,
};
