'use strict';
/** Module E: small-facility (< 5 responses) privacy masking. */
const request = require('supertest');
const { pool } = require('../src/db/pool');
const { app, resetWorld, validAnswers, login } = require('./helpers');
const privacy = require('../src/services/privacy');

describe('maskFacilityBreakdown (unit)', () => {
  const row = (n) => ({ facilityId: 1, facilityName: 'X', peerTier: 1, totalResponses: n, cadreBreakdown: { nurse: { responses: n } } });
  test('4 responses -> masked, breakdown removed', () => {
    const r = privacy.maskFacilityBreakdown(row(4), 5);
    expect(r.masked).toBe(true);
    expect(r.cadreBreakdown).toBeNull();
    expect(r.totalResponses).toBe(4);
  });
  test('exactly 5 responses -> visible', () => {
    const r = privacy.maskFacilityBreakdown(row(5), 5);
    expect(r.masked).toBe(false);
    expect(r.cadreBreakdown.nurse.responses).toBe(5);
  });
  test('in a large facility, cadre cells under 5 are suppressed (no count, no average)', () => {
    const r = privacy.maskFacilityBreakdown({ facilityId: 2, facilityName: 'Y', peerTier: 3, totalResponses: 40,
      cadreBreakdown: { nurse: { responses: 30, teamworkAvg: 3.9 }, support_driver: { responses: 1, teamworkAvg: 2 } } }, 5);
    expect(r.masked).toBe(false);
    expect(r.cadreBreakdown.nurse).toEqual({ responses: 30, teamworkAvg: 3.9 });
    expect(r.cadreBreakdown.support_driver).toEqual({ masked: true });
  });
  test('comments from small facilities are withheld', () => {
    const counts = new Map([[1, 4], [2, 5]]);
    const out = privacy.filterComments([{ facilityId: 1, serviceComment: 'a' }, { facilityId: 2, serviceComment: 'b' }], counts, 5);
    expect(out.map((c) => c.facilityId)).toEqual([2]);
  });
});

describe('analytics API masking (integration)', () => {
  let world; let token;
  beforeAll(async () => {
    world = await resetWorld();
    // Facility C (Gamma): 4 responses -> masked. Facility A (Alpha): 5 responses -> visible.
    const cadres = ['doctor', 'nurse', 'support_cleaner', 'support_driver', 'nurse'];
    for (const [i, s] of world.staff.C.slice(0, 4).entries()) {
      await request(app).post('/api/staff/surveys').send({ identifier: s.pno, answers: validAnswers(world.fac.C, { cadre: cadres[i], serviceComment: 'Gamma secret comment' }) });
    }
    for (const s of world.staff.A.slice(0, 5)) {
      await request(app).post('/api/staff/surveys').send({ identifier: s.pno, answers: validAnswers(world.fac.A, { cadre: 'nurse', serviceComment: 'Alpha visible comment' }) });
    }
    token = await login('admin');
  });
  afterAll(() => pool.end());

  test('facility with < 5 responses has its cadre breakdown hidden', async () => {
    const res = await request(app).get('/api/admin/analytics/cadre').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const gamma = res.body.facilities.find((f) => f.facilityId === world.fac.C.id);
    const alpha = res.body.facilities.find((f) => f.facilityId === world.fac.A.id);
    expect(gamma).toMatchObject({ masked: true, totalResponses: 4, cadreBreakdown: null });
    expect(JSON.stringify(gamma)).not.toMatch(/doctor|support_cleaner/);
    expect(alpha.masked).toBe(false);
    expect(alpha.cadreBreakdown.nurse.responses).toBe(5);
  });

  test('county-level cadre cells below the threshold are suppressed too', async () => {
    const res = await request(app).get('/api/admin/analytics/cadre').set('Authorization', `Bearer ${token}`);
    expect(res.body.countyBreakdown.doctor).toEqual({ masked: true }); // 1 doctor county-wide
    expect(res.body.countyBreakdown.nurse).toEqual({ responses: 6 }); // 5 Alpha + 1 Gamma
    expect(res.body.countyBreakdown.records_admin).toEqual({ responses: 0 });
  });

  test('free-text comments from small facilities are withheld', async () => {
    const res = await request(app).get('/api/admin/analytics/comments').set('Authorization', `Bearer ${token}`);
    const text = JSON.stringify(res.body.comments);
    expect(text).toContain('Alpha visible comment');
    expect(text).not.toContain('Gamma secret comment');
    expect(res.body.hiddenForPrivacy).toBe(4);
    expect(text).not.toMatch(/cadre|tenure/);
  });
});
