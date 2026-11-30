'use strict';
const { withTransaction } = require('../db/pool');

/** Snapshot eligible staff counts per facility for a cycle (used for turnout %). */
async function refreshEligibleCounts(client, cycleId) {
  await client.query(
    `INSERT INTO cycle_turnout (cycle_id, facility_id, eligible_count, submitted_count)
     SELECT $1, f.id, count(s.id) FILTER (WHERE s.active), 0
       FROM facilities f LEFT JOIN eligible_staff s ON s.facility_id = f.id
      GROUP BY f.id
     ON CONFLICT (cycle_id, facility_id) DO UPDATE SET eligible_count = EXCLUDED.eligible_count`,
    [cycleId]
  );
}

/** Opens a new cycle: closes the old one, resets has_submitted, snapshots eligibility. */
async function openCycle({ name, quarter, opensOn, closesOn }) {
  return withTransaction(async (client) => {
    await client.query('UPDATE survey_cycles SET is_active = FALSE WHERE is_active');
    const { rows } = await client.query(
      `INSERT INTO survey_cycles (name, quarter, opens_on, closes_on, is_active)
       VALUES ($1,$2,$3,$4,TRUE)
       ON CONFLICT (quarter) DO UPDATE SET name = EXCLUDED.name, opens_on = EXCLUDED.opens_on,
         closes_on = EXCLUDED.closes_on, is_active = TRUE
       RETURNING *`,
      [name, quarter, opensOn, closesOn]
    );
    const cycle = rows[0];
    const existing = await client.query('SELECT count(*)::int AS n FROM submission_receipts WHERE cycle_id = $1', [cycle.id]);
    if (existing.rows[0].n === 0) {
      await client.query('UPDATE eligible_staff SET has_submitted = FALSE WHERE has_submitted');
    }
    await refreshEligibleCounts(client, cycle.id);
    return cycle;
  });
}

module.exports = { openCycle, refreshEligibleCounts };
