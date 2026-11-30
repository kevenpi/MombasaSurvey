'use strict';
/** End-to-end scoring from database rows, including fairness flag verification status. */
const request = require('supertest');
const { pool, query } = require('../src/db/pool');
const { app, resetWorld, validAnswers, login } = require('./helpers');
const { computeAndStoreQuarter } = require('../src/services/scoreRepository');
const { equipmentKeys, ipcKeys } = require('../src/services/definitions');

let world;
beforeEach(async () => { world = await resetWorld(); });
afterAll(() => pool.end());

async function addSpotCheck(facilityId, inspectorId, visitDate, failedEquipment = []) {
  const ipc = Object.fromEntries(ipcKeys.map((k) => [k, true]));
  const eq = Object.fromEntries(equipmentKeys.map((k) => [k, !failedEquipment.includes(k)]));
  await query(
    `INSERT INTO spot_checks (facility_id, inspector_id, visit_date, ipc_results, equipment_results, ipc_passed, ipc_total, equipment_passed, equipment_total)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [facilityId, inspectorId, visitDate, ipc, eq, 20, 20, 15 - failedEquipment.length, 15]
  );
}

async function addPatients(facilityId, n, month, rating = 5) {
  for (let i = 0; i < n; i += 1) {
    await query('INSERT INTO patient_feedback (facility_id, courtesy_rating, clarity_rating, departments, submitted_at) VALUES ($1,$2,$2,$3,$4)',
      [facilityId, rating, ['opd'], `${month}-10T09:00:00Z`]);
  }
}

test('only a VERIFIED fairness flag excuses a failed equipment item', async () => {
  const { fac, users } = world;
  await addSpotCheck(fac.A.id, users.schmt_kisauni.id, '2026-10-20', ['eq_oxygen']);
  await addSpotCheck(fac.B.id, users.schmt_kisauni.id, '2026-10-20', ['eq_oxygen']);
  // A: verified flag reported before the visit. B: flag still awaiting verification.
  await query(`INSERT INTO fairness_flags (facility_id, item_key, category, description, status, reported_by, reported_on, verified_by, verified_on)
               VALUES ($1,'eq_oxygen','broken_equipment','Concentrator broken','verified',$2,'2026-10-02',$3,'2026-10-03')`,
  [fac.A.id, users.incharge_a.id, users.schmt_kisauni.id]);
  await query(`INSERT INTO fairness_flags (facility_id, item_key, category, description, status, reported_by, reported_on)
               VALUES ($1,'eq_oxygen','broken_equipment','Concentrator broken','reported',$2,'2026-10-02')`,
  [fac.B.id, users.schmt_kisauni.id]);

  const results = await computeAndStoreQuarter('2026-Q4', { asOf: '2026-11-18' });
  expect(results.find((r) => r.facilityId === fac.A.id).components.equipment).toBe(10);
  expect(results.find((r) => r.facilityId === fac.B.id).components.equipment).toBe(9.33);
});

test('a flag reported AFTER the visit does not retroactively excuse it', async () => {
  const { fac, users } = world;
  await addSpotCheck(fac.A.id, users.schmt_kisauni.id, '2026-10-20', ['eq_oxygen']);
  await query(`INSERT INTO fairness_flags (facility_id, item_key, category, description, status, reported_by, reported_on, verified_by, verified_on)
               VALUES ($1,'eq_oxygen','broken_equipment','Late report','verified',$2,'2026-10-25',$3,'2026-10-26')`,
  [fac.A.id, users.incharge_a.id, users.schmt_kisauni.id]);
  const results = await computeAndStoreQuarter('2026-Q4', { asOf: '2026-11-18' });
  expect(results.find((r) => r.facilityId === fac.A.id).components.equipment).toBe(9.33);
});

test('full pipeline: turnout gate, patient gate, previous quarter bonus and stored snapshot', async () => {
  const { fac, users, staff } = world;
  // Facility A: 6 of 10 staff respond (60%), 30 patients in October -> eligible.
  for (const s of staff.A.slice(0, 6)) {
    const r = await request(app).post('/api/staff/surveys').send({ identifier: s.pno, answers: validAnswers(fac.A) });
    expect(r.status).toBe(201);
  }
  // Facility B: 5 of 10 (50%) -> ineligible.
  for (const s of staff.B.slice(0, 5)) {
    await request(app).post('/api/staff/surveys').send({ identifier: s.pno, answers: validAnswers(fac.B) });
  }
  await addPatients(fac.A.id, 30, '2026-10');
  await addPatients(fac.B.id, 30, '2026-10');
  await addSpotCheck(fac.A.id, users.schmt_kisauni.id, '2026-10-20');

  // Previous quarter base for A was low -> Most Improved bonus.
  await query(`INSERT INTO quarterly_scores (facility_id, quarter, peer_tier, patient_rating_pts, complaint_wait_pts, ipc_pts, equipment_pts,
                 safety_reporting_pts, teamwork_pts, turnout_pts, base_score, total_score, turnout_rate, patient_responses, min_monthly_patient, eligible)
               VALUES ($1,'2026-Q3',1,0,0,0,0,0,0,0,40,40,0,0,0,false)`, [fac.A.id]);

  const results = await computeAndStoreQuarter('2026-Q4', { asOf: '2026-11-18' });
  const a = results.find((r) => r.facilityId === fac.A.id);
  const b = results.find((r) => r.facilityId === fac.B.id);
  expect(a.turnoutRate).toBe(0.6);
  expect(a.eligible).toBe(true);
  expect(a.bonus).toBe(10);
  expect(a.award).toBe('top_scoring');
  expect(b.eligible).toBe(false);
  expect(b.ineligibleReasons.join(' ')).toMatch(/50\.0%/);

  // teamwork avg 3.5 -> 6.25; reports 1/2 -> 5; turnout 6; patients 20+15; ipc 15; eq 10
  expect(a.components).toEqual({ patientRating: 20, complaintWait: 15, ipc: 15, equipment: 10, safetyReporting: 5, teamwork: 6.25, turnout: 6 });
  expect(a.base).toBe(77.25);
  expect(a.total).toBe(87.25);

  const token = await login('admin');
  const api = await request(app).get('/api/admin/scores?quarter=2026-Q4').set('Authorization', `Bearer ${token}`);
  expect(api.status).toBe(200);
  const stored = api.body.scores.find((x) => x.facilityId === fac.A.id);
  expect(stored.total).toBe(87.25);
  expect(stored.sections).toEqual({ customerService: 35, patientSafety: 30, teamworkTurnout: 12.25 });
});
