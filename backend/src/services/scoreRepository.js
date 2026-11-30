'use strict';
// Gathers raw quarter data from PostgreSQL, runs the pure scoring engine, stores snapshots.
const { pool } = require('../db/pool');
const scoring = require('./scoring');

async function gatherQuarterInputs(client, quarter, asOf) {
  const { start, end } = scoring.quarterBounds(quarter);
  const months = scoring.elapsedMonths(quarter, asOf);

  const facilities = (await client.query(
    'SELECT id, name, peer_tier, kephl_level, sub_county FROM facilities WHERE active ORDER BY id'
  )).rows;

  const patient = (await client.query(
    `SELECT facility_id, count(*)::int AS count,
            avg(courtesy_rating)::float AS avg_courtesy, avg(clarity_rating)::float AS avg_clarity,
            avg(CASE WHEN courtesy_rating <= $3 OR clarity_rating <= $3 THEN 1 ELSE 0 END)::float AS complaint_rate
       FROM patient_feedback WHERE submitted_at >= $1 AND submitted_at < $2
      GROUP BY facility_id`,
    [start, end, scoring.RUBRIC.COMPLAINT_RATING_MAX]
  )).rows;

  const monthly = (await client.query(
    `SELECT facility_id, to_char(submitted_at AT TIME ZONE 'Africa/Nairobi', 'YYYY-MM') AS month, count(*)::int AS n
       FROM patient_feedback WHERE submitted_at >= $1 AND submitted_at < $2
      GROUP BY 1, 2`,
    [start, end]
  )).rows;

  // Each spot-check with the number of failed equipment items excused by a verified fairness flag.
  const checks = (await client.query(
    `SELECT sc.id, sc.facility_id, sc.ipc_passed, sc.ipc_total, sc.equipment_passed, sc.equipment_total,
            (SELECT count(*)::int FROM jsonb_each(sc.equipment_results) e
              WHERE e.value = 'false'::jsonb
                AND EXISTS (SELECT 1 FROM fairness_flags ff
                             WHERE ff.facility_id = sc.facility_id AND ff.item_key = e.key
                               AND ff.status IN ('verified', 'resolved')
                               AND ff.reported_on <= sc.visit_date
                               AND (ff.resolved_on IS NULL OR ff.resolved_on >= sc.visit_date))
            ) AS excused_failures
       FROM spot_checks sc WHERE sc.visit_date >= $1 AND sc.visit_date < $2`,
    [start, end]
  )).rows;

  const cycle = (await client.query('SELECT id FROM survey_cycles WHERE quarter = $1', [quarter])).rows[0];
  let turnout = [];
  let staffAgg = [];
  if (cycle) {
    turnout = (await client.query(
      'SELECT facility_id, eligible_count, submitted_count FROM cycle_turnout WHERE cycle_id = $1', [cycle.id]
    )).rows;
    staffAgg = (await client.query(
      `SELECT facility_id, avg(teamwork_score)::float AS teamwork_avg, avg(reports_made)::float AS mean_reports
         FROM survey_responses WHERE cycle_id = $1 GROUP BY facility_id`, [cycle.id]
    )).rows;
  }

  const prevQ = scoring.previousQuarter(quarter);
  const prev = (await client.query(
    'SELECT facility_id, base_score, award FROM quarterly_scores WHERE quarter = $1', [prevQ]
  )).rows;

  const idx = (rows) => new Map(rows.map((r) => [r.facility_id, r]));
  const P = idx(patient); const T = idx(turnout); const S = idx(staffAgg); const PR = idx(prev);

  return {
    months,
    previousTopIds: new Set(prev.filter((r) => r.award === 'top_scoring').map((r) => r.facility_id)),
    facilities: facilities.map((f) => {
      const p = P.get(f.id);
      const t = T.get(f.id);
      const s = S.get(f.id);
      const prevRow = PR.get(f.id);
      return {
        facility: f,
        input: {
          patient: p ? { count: p.count, avgCourtesy: p.avg_courtesy, avgClarity: p.avg_clarity, complaintRate: p.complaint_rate } : { count: 0 },
          monthlyPatientCounts: months.map((m) => (monthly.find((x) => x.facility_id === f.id && x.month === m) || { n: 0 }).n),
          spotChecks: checks.filter((c) => c.facility_id === f.id).map((c) => ({
            ipcPassed: c.ipc_passed, ipcTotal: c.ipc_total, equipmentPassed: c.equipment_passed,
            equipmentTotal: c.equipment_total, excusedFailures: c.excused_failures,
          })),
          staff: {
            eligible: t ? t.eligible_count : 0,
            submitted: t ? t.submitted_count : 0,
            teamworkAvg: s ? s.teamwork_avg : null,
            meanReports: s ? s.mean_reports : null,
          },
          previousBase: prevRow ? prevRow.base_score : null,
        },
        patientResponses: p ? p.count : 0,
      };
    }),
  };
}

async function computeAndStoreQuarter(quarter, { asOf = new Date().toISOString().slice(0, 10) } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const data = await gatherQuarterInputs(client, quarter, asOf);
    const results = data.facilities.map(({ facility, input, patientResponses }) => ({
      facilityId: facility.id,
      facilityName: facility.name,
      peerTier: facility.peer_tier,
      subCounty: facility.sub_county,
      patientResponses,
      ...scoring.computeFacilityScore(input),
    }));
    scoring.assignAwards(results, data.previousTopIds);

    await client.query('DELETE FROM quarterly_scores WHERE quarter = $1', [quarter]);
    for (const r of results) {
      const c = r.components;
      await client.query(
        `INSERT INTO quarterly_scores (facility_id, quarter, peer_tier, patient_rating_pts, complaint_wait_pts,
           ipc_pts, equipment_pts, safety_reporting_pts, teamwork_pts, turnout_pts, base_score, improvement_pct,
           improved_bonus, total_score, turnout_rate, patient_responses, min_monthly_patient, eligible,
           ineligible_reasons, locked_out, award, tier_rank, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [r.facilityId, quarter, r.peerTier, c.patientRating, c.complaintWait, c.ipc, c.equipment,
          c.safetyReporting, c.teamwork, c.turnout, r.base, r.improvementPct, r.bonus, r.total, r.turnoutRate,
          r.patientResponses, r.minMonthlyPatient, r.eligible, r.ineligibleReasons, r.lockedOut, r.award,
          r.tierRank, r.notes]
      );
    }
    await client.query('COMMIT');
    return results;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { gatherQuarterInputs, computeAndStoreQuarter };
