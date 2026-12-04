'use strict';
/** Offline queue sync endpoint behaviour (server side). Client queue is tested in frontend/. */
const request = require('supertest');
const { randomUUID } = require('crypto');
const { pool, query } = require('../src/db/pool');
const { app, resetWorld, validAnswers } = require('./helpers');

let world;
beforeEach(async () => { world = await resetWorld(); });
afterAll(() => pool.end());

const staffItem = (identifier, facility, id = randomUUID()) => ({
  type: 'staff_survey', clientSubmissionId: id, queuedAt: Date.now() - 3600e3,
  payload: { identifier, answers: validAnswers(facility) },
});
const patientItem = (facilityId, id = randomUUID(), extra = {}) => ({
  type: 'patient_feedback', clientSubmissionId: id, queuedAt: Date.now() - 7200e3,
  payload: { facilityId, courtesyRating: 4, clarityRating: 3, department: 'opd', language: 'sw', ...extra },
});

test('a mixed offline batch is processed item by item with individual outcomes', async () => {
  const items = [
    staffItem(world.staff.A[0].pno, world.fac.A),
    staffItem(world.staff.A[0].pno, world.fac.A), // same person queued twice on the device
    staffItem('NOPE999', world.fac.A),
    patientItem(world.fac.A.id),
    { ...staffItem(world.staff.A[1].pno, world.fac.A), payload: { identifier: world.staff.A[1].pno, answers: { facilityId: 1 } } },
  ];
  const res = await request(app).post('/api/sync').send({ items });
  expect(res.status).toBe(200);
  expect(res.body.results.map((r) => r.status)).toEqual(['accepted', 'duplicate', 'rejected', 'accepted', 'rejected']);
  expect(res.body.results[2].code).toBe('NOT_ELIGIBLE');
  expect((await query('SELECT count(*)::int AS n FROM survey_responses')).rows[0].n).toBe(1);
  const p = (await query('SELECT via_offline_sync, submitted_at FROM patient_feedback')).rows[0];
  expect(p.via_offline_sync).toBe(true);
  expect(Date.now() - new Date(p.submitted_at).getTime()).toBeGreaterThan(3600e3); // original queue time kept
});

test('replaying the same clientSubmissionId (lost response) is idempotent', async () => {
  const id = randomUUID();
  const pid = randomUUID();
  const batch = { items: [staffItem(world.staff.B[0].pno, world.fac.B, id), patientItem(world.fac.B.id, pid)] };
  const first = await request(app).post('/api/sync').send(batch);
  const second = await request(app).post('/api/sync').send(batch);
  expect(first.body.results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
  expect(second.body.results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
  expect((await query('SELECT count(*)::int AS n FROM survey_responses')).rows[0].n).toBe(1);
  expect((await query('SELECT count(*)::int AS n FROM patient_feedback')).rows[0].n).toBe(1);
});

test('items submitted while no cycle is open are told to retry (kept in queue)', async () => {
  await query('UPDATE survey_cycles SET is_active = FALSE');
  const res = await request(app).post('/api/sync').send({ items: [staffItem(world.staff.A[0].pno, world.fac.A)] });
  expect(res.body.results[0]).toMatchObject({ status: 'retry', code: 'NO_ACTIVE_CYCLE' });
});

test('offline patient spam (honeypot filled) is rejected', async () => {
  const res = await request(app).post('/api/sync').send({ items: [patientItem(world.fac.A.id, randomUUID(), { website: 'http://spam' })] });
  expect(res.body.results[0]).toMatchObject({ status: 'rejected', code: 'SPAM_SUSPECTED' });
});

test('batch size is bounded', async () => {
  const items = Array.from({ length: 51 }, () => patientItem(world.fac.A.id));
  expect((await request(app).post('/api/sync').send({ items })).status).toBe(400);
  expect((await request(app).post('/api/sync').send({ items: [] })).status).toBe(400);
});

test('concurrent retries of the same patient feedback save one response', async () => {
  const item = patientItem(world.fac.A.id);
  const submit = () => request(app).post('/api/sync').send({ items: [item] });
  const responses = await Promise.all([submit(), submit()]);
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(response.body.results[0].status).toBe('accepted');
  }
  const count = await query('SELECT count(*)::int AS n FROM patient_feedback');
  expect(count.rows[0].n).toBe(1);
});
