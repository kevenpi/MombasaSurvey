'use strict';
/**
 * Module A: duplicate P/No blocking and strict PII stripping.
 */
const request = require('supertest');
const crypto = require('crypto');
const { pool, query } = require('../src/db/pool');
const { app, resetWorld, validAnswers } = require('./helpers');
const { buildAnonymousResponse, identityHash, RESPONSE_COLUMNS } = require('../src/services/anonymizer');

let world;
beforeEach(async () => { world = await resetWorld(); });
afterAll(() => pool.end());

const submit = (identifier, answers, headers = {}) =>
  request(app).post('/api/staff/surveys').set(headers).send({ identifier, answers });

describe('P/No verification', () => {
  test('eligible staff can verify and get a facility hint', async () => {
    const res = await request(app).post('/api/staff/verify').send({ identifier: world.staff.A[0].pno });
    expect(res.status).toBe(200);
    expect(res.body.eligible).toBe(true);
    expect(res.body.facilityHint.id).toBe(world.fac.A.id);
  });

  test('unknown and inactive numbers are rejected', async () => {
    expect((await request(app).post('/api/staff/verify').send({ identifier: '000000' })).status).toBe(404);
    expect((await request(app).post('/api/staff/verify').send({ identifier: 'INACTIVE1' })).status).toBe(404);
  });

  test('national ID works as an alternative identifier', async () => {
    const res = await request(app).post('/api/staff/verify').send({ identifier: world.staff.B[0].nid });
    expect(res.status).toBe(200);
  });
});

describe('duplicate submission blocking', () => {
  test('second submission with the same P/No is blocked with 409', async () => {
    const pno = world.staff.A[0].pno;
    const first = await submit(pno, validAnswers(world.fac.A));
    expect(first.status).toBe(201);
    const second = await submit(pno, validAnswers(world.fac.A));
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ALREADY_SUBMITTED');
    const verify = await request(app).post('/api/staff/verify').send({ identifier: pno });
    expect(verify.status).toBe(409);
    const { rows } = await query('SELECT count(*)::int AS n FROM survey_responses');
    expect(rows[0].n).toBe(1);
  });

  test('switching to the National ID of the same person is still blocked', async () => {
    const s = world.staff.A[1];
    expect((await submit(s.pno, validAnswers(world.fac.A))).status).toBe(201);
    expect((await submit(s.nid, validAnswers(world.fac.A))).status).toBe(409);
  });

  test('lower/upper case P/No variants are treated as the same person', async () => {
    await query("UPDATE eligible_staff SET payroll_no = 'MSA77' WHERE payroll_no = $1", [world.staff.A[2].pno]);
    expect((await submit('msa77', validAnswers(world.fac.A))).status).toBe(201);
    expect((await submit('MSA77', validAnswers(world.fac.A))).status).toBe(409);
  });

  test('concurrent double-submit results in exactly one stored response', async () => {
    const pno = world.staff.B[0].pno;
    const results = await Promise.all([1, 2, 3, 4].map(() => submit(pno, validAnswers(world.fac.B))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    const { rows } = await query('SELECT count(*)::int AS n FROM survey_responses');
    expect(rows[0].n).toBe(1);
  });

  test('the receipt hash blocks a duplicate even if has_submitted is tampered back to false', async () => {
    const pno = world.staff.A[3].pno;
    expect((await submit(pno, validAnswers(world.fac.A))).status).toBe(201);
    await query('UPDATE eligible_staff SET has_submitted = FALSE WHERE payroll_no = $1', [pno]);
    expect((await submit(pno, validAnswers(world.fac.A))).status).toBe(409);
  });
});

describe('PII / P/No stripping', () => {
  test('stored response contains no P/No, National ID, name, phone or IP address', async () => {
    const s = world.staff.A[0];
    const ip = '203.0.113.77';
    const res = await submit(s.pno, validAnswers(world.fac.A), { 'X-Forwarded-For': ip, 'User-Agent': 'TestPhone/1.0' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'accepted' }); // no response ID handed back either

    const row = (await query('SELECT * FROM survey_responses')).rows[0];
    const serialised = JSON.stringify(row);
    for (const secret of [s.pno, s.nid, s.name, '07999', ip, 'TestPhone']) {
      expect(serialised).not.toContain(secret);
    }
    expect(row.submitted_on).toMatch(/^\d{4}-\d{2}-\d{2}$/); // date precision only
  });

  test('no table anywhere in the database stores the client IP or user agent', async () => {
    const ip = '198.51.100.23';
    await submit(world.staff.A[0].pno, validAnswers(world.fac.A), { 'X-Forwarded-For': ip, 'User-Agent': 'UniqueAgent123' });
    const tables = (await query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")).rows;
    for (const { table_name: t } of tables) {
      const { rows } = await query(`SELECT count(*)::int AS n FROM "${t}" x WHERE row_to_json(x)::text LIKE '%' || $1 || '%' OR row_to_json(x)::text LIKE '%UniqueAgent123%'`, [ip]);
      expect({ table: t, hits: rows[0].n }).toEqual({ table: t, hits: 0 });
    }
  });

  test('schema: survey_responses has no identifying columns and no link to eligible_staff', async () => {
    const cols = (await query("SELECT column_name FROM information_schema.columns WHERE table_name = 'survey_responses'")).rows.map((r) => r.column_name);
    for (const c of cols) expect(c).not.toMatch(/payroll|national|staff_id|phone|ip|user_agent|name|created_at/);
    const fks = (await query(`
      SELECT ccu.table_name AS target FROM information_schema.table_constraints tc
      JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
      WHERE tc.table_name IN ('survey_responses', 'peer_nominations', 'submission_receipts') AND tc.constraint_type = 'FOREIGN KEY'`)).rows;
    expect(fks.map((f) => f.target)).not.toContain('eligible_staff');
    const staffCols = (await query("SELECT column_name FROM information_schema.columns WHERE table_name = 'eligible_staff'")).rows.map((r) => r.column_name);
    expect(staffCols.some((c) => /submitted_at|updated_at/.test(c))).toBe(false); // no timing side channel
  });

  test('receipt is a one-way salted HMAC, not the P/No', async () => {
    const s = world.staff.A[0];
    await submit(s.pno, validAnswers(world.fac.A));
    const receipt = (await query('SELECT * FROM submission_receipts')).rows[0];
    expect(receipt.identity_hash).toHaveLength(64);
    expect(receipt.identity_hash).not.toContain(s.pno);
    expect(receipt.identity_hash).toBe(identityHash(world.cycle.id, s.pno, 'test-pepper'));
    const unsalted = crypto.createHash('sha256').update(s.pno).digest('hex');
    expect(receipt.identity_hash).not.toBe(unsalted);
    const staff = (await query('SELECT has_submitted FROM eligible_staff WHERE payroll_no = $1', [s.pno])).rows[0];
    expect(staff.has_submitted).toBe(true);
  });

  test('smuggled identifying fields inside answers are rejected outright', async () => {
    const res = await submit(world.staff.A[0].pno, { ...validAnswers(world.fac.A), payrollNo: world.staff.A[0].pno });
    expect(res.status).toBe(400);
    const { rows } = await query('SELECT count(*)::int AS n FROM survey_responses');
    expect(rows[0].n).toBe(0);
    const staff = (await query('SELECT has_submitted FROM eligible_staff WHERE payroll_no = $1', [world.staff.A[0].pno])).rows[0];
    expect(staff.has_submitted).toBe(false);
  });

  test('buildAnonymousResponse only emits allow-listed columns', () => {
    const row = buildAnonymousResponse(validAnswers(world.fac.A), 1);
    expect(Object.keys(row).sort()).toEqual([...RESPONSE_COLUMNS].sort());
  });

  test('peer nomination is stored separately with no link to the response', async () => {
    await submit(world.staff.A[0].pno, validAnswers(world.fac.A));
    const nom = (await query('SELECT * FROM peer_nominations')).rows[0];
    expect(nom.category).toBe('customer_support');
    expect(Object.keys(nom)).not.toContain('response_id');
  });

  test('turnout counters increment without identifying anyone', async () => {
    await submit(world.staff.A[0].pno, validAnswers(world.fac.A));
    await submit(world.staff.A[1].pno, validAnswers(world.fac.B)); // self-reports another facility
    const t = (await query('SELECT * FROM cycle_turnout WHERE facility_id = $1', [world.fac.A.id])).rows[0];
    expect(t).toMatchObject({ eligible_count: 10, submitted_count: 2 }); // counted against HOME facility
  });
});

describe('validation', () => {
  test('rejects more than 3 bottlenecks and more than 2 delay points', async () => {
    const a = validAnswers(world.fac.A, { bottlenecks: ['staff_shortage', 'drug_stockouts', 'paperwork', 'space'] });
    expect((await submit(world.staff.A[0].pno, a)).status).toBe(400);
    const b = validAnswers(world.fac.A, { delayPoints: ['pharmacy', 'triage', 'laboratory'] });
    expect((await submit(world.staff.A[0].pno, b)).status).toBe(400);
  });

  test('rejects open text over 200 characters', async () => {
    const a = validAnswers(world.fac.A, { serviceComment: 'x'.repeat(201) });
    expect((await submit(world.staff.A[0].pno, a)).status).toBe(400);
  });

  test('no active cycle returns 423', async () => {
    await query('UPDATE survey_cycles SET is_active = FALSE');
    expect((await submit(world.staff.A[0].pno, validAnswers(world.fac.A))).status).toBe(423);
  });
});
