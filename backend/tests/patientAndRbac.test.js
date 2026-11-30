'use strict';
const request = require('supertest');
const { pool, query } = require('../src/db/pool');
const { app, resetWorld, validAnswers, login } = require('./helpers');
const captcha = require('../src/services/captcha');
const { cell, parseCsv } = require('../src/services/csv');
const { normaliseKenyanPhone, providers } = require('../src/services/sms');
const defs = require('../src/services/definitions');

let world;
beforeAll(async () => { world = await resetWorld(); });
afterAll(() => pool.end());

const auth = (t) => ({ Authorization: `Bearer ${t}` });

describe('patient exit micro-survey', () => {
  const base = () => ({ facilityId: world.fac.A.id, courtesyRating: 5, clarityRating: 4, department: 'mch', language: 'sw', startedAt: Date.now() - 15000 });

  test('the CAPTCHA token does not reveal the answer', () => {
    const c = captcha.createChallenge();
    const decoded = Buffer.from(c.token.split('.')[0], 'base64url').toString();
    for (const icon of captcha.ICONS) expect(decoded).not.toContain(`"${icon.key}"`);
  });

  test('correct picture is accepted, wrong picture and reused token are rejected', async () => {
    const c = (await request(app).get('/api/patient/challenge')).body;
    const answer = captcha.ICONS.find((i) => i.emoji === c.target.emoji).key;
    const wrong = c.options.find((o) => o.key !== answer).key;
    expect((await request(app).post('/api/patient/feedback').send({ ...base(), captchaToken: c.token, captchaAnswer: wrong })).status).toBe(400);
    expect((await request(app).post('/api/patient/feedback').send({ ...base(), captchaToken: c.token, captchaAnswer: answer })).status).toBe(201);
    const reuse = await request(app).post('/api/patient/feedback').send({ ...base(), captchaToken: c.token, captchaAnswer: answer });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('CAPTCHA_FAILED');
  });

  test('missing CAPTCHA, filled honeypot and bot-speed submissions are rejected', async () => {
    expect((await request(app).post('/api/patient/feedback').send(base())).status).toBe(400);
    const c = (await request(app).get('/api/patient/challenge')).body;
    const answer = captcha.ICONS.find((i) => i.emoji === c.target.emoji).key;
    const hp = await request(app).post('/api/patient/feedback').send({ ...base(), website: 'x', captchaToken: c.token, captchaAnswer: answer });
    expect(hp.body.error.code).toBe('SPAM_SUSPECTED');
    const fast = await request(app).post('/api/patient/feedback').send({ ...base(), startedAt: Date.now() - 500, captchaToken: c.token, captchaAnswer: answer });
    expect(fast.body.error.code).toBe('SPAM_SUSPECTED');
  });

  test('ratings must be 1–5 and the facility must exist', async () => {
    expect((await request(app).post('/api/patient/feedback').send({ ...base(), courtesyRating: 6 })).status).toBe(400);
    const c = (await request(app).get('/api/patient/challenge')).body;
    const answer = captcha.ICONS.find((i) => i.emoji === c.target.emoji).key;
    expect((await request(app).post('/api/patient/feedback').send({ ...base(), facilityId: 99999, captchaToken: c.token, captchaAnswer: answer })).status).toBe(400);
  });

  test('expired CAPTCHA tokens fail', () => {
    const c = captcha.createChallenge({ now: Date.now() - 3600e3 });
    const answer = captcha.ICONS.find((i) => i.emoji === c.target.emoji).key;
    expect(captcha.checkChallenge(c.token, answer)).toBeNull();
  });
});

describe('RBAC', () => {
  test('anonymous users cannot reach admin or spot-check endpoints', async () => {
    expect((await request(app).get('/api/admin/summary')).status).toBe(401);
    expect((await request(app).post('/api/spot-checks').send({})).status).toBe(401);
  });

  test('SCHMT inspectors cannot export the non-responder list or send SMS', async () => {
    const t = await login('schmt_kisauni');
    expect((await request(app).get('/api/admin/non-responders.csv').set(auth(t))).status).toBe(403);
    expect((await request(app).post('/api/admin/sms/reminders').set(auth(t)).send({})).status).toBe(403);
  });

  test('SCHMT inspectors only see and inspect facilities in their sub-county', async () => {
    const t = await login('schmt_kisauni');
    const payload = (facilityId) => ({
      facilityId, visitDate: '2026-11-01',
      ipc: Object.fromEntries(defs.ipcKeys.map((k) => [k, true])),
      equipment: Object.fromEntries(defs.equipmentKeys.map((k) => [k, k !== 'eq_oxygen'])),
    });
    const ok = await request(app).post('/api/spot-checks').set(auth(t)).send(payload(world.fac.A.id));
    expect(ok.status).toBe(201);
    expect(ok.body.score).toMatchObject({ total: 34, max: 35 });
    expect(ok.body.failedEquipment).toEqual(['eq_oxygen']);
    expect((await request(app).post('/api/spot-checks').set(auth(t)).send(payload(world.fac.C.id))).status).toBe(403); // Likoni
    const turnout = await request(app).get('/api/admin/turnout').set(auth(t));
    expect(turnout.body.facilities.map((f) => f.facilityId).sort()).toEqual([world.fac.A.id, world.fac.B.id].sort());
  });

  test('incomplete spot-check checklists are rejected', async () => {
    const t = await login('schmt_kisauni');
    const res = await request(app).post('/api/spot-checks').set(auth(t)).send({ facilityId: world.fac.A.id, visitDate: '2026-11-01', ipc: {}, equipment: {} });
    expect(res.status).toBe(400);
  });

  test('fairness flags: in-charge reports for own facility only; verification needs a second person', async () => {
    const ic = await login('incharge_a');
    const flag = { facilityId: world.fac.A.id, itemKey: 'eq_oxygen', category: 'broken_equipment', description: 'Concentrator broken since Oct', hqReference: 'BME-1' };
    const created = await request(app).post('/api/fairness-flags').set(auth(ic)).send(flag);
    expect(created.status).toBe(201);
    expect((await request(app).post('/api/fairness-flags').set(auth(ic)).send({ ...flag, facilityId: world.fac.B.id })).status).toBe(403);
    expect((await request(app).patch(`/api/fairness-flags/${created.body.id}/verify`).set(auth(ic)).send({ decision: 'verified' })).status).toBe(403);

    const insp = await login('schmt_kisauni');
    const own = await request(app).post('/api/fairness-flags').set(auth(insp)).send(flag);
    expect((await request(app).patch(`/api/fairness-flags/${own.body.id}/verify`).set(auth(insp)).send({ decision: 'verified' })).body.error.code).toBe('SELF_VERIFY');
    const insp2 = await login('schmt_kisauni2');
    expect((await request(app).patch(`/api/fairness-flags/${own.body.id}/verify`).set(auth(insp2)).send({ decision: 'verified' })).status).toBe(200);
    const likoni = await login('schmt_likoni');
    expect((await request(app).patch(`/api/fairness-flags/${created.body.id}/verify`).set(auth(likoni)).send({ decision: 'verified' })).status).toBe(403);
    expect((await request(app).patch(`/api/fairness-flags/${created.body.id}/verify`).set(auth(insp)).send({ decision: 'verified' })).status).toBe(200);
    expect((await request(app).patch(`/api/fairness-flags/${created.body.id}/resolve`).set(auth(insp)).send()).status).toBe(200);
  });

  test('account locks after 5 failed logins', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).post('/api/auth/login').send({ username: 'schmt_likoni', password: 'wrong' })).status).toBe(401);
    }
    expect((await request(app).post('/api/auth/login').send({ username: 'schmt_likoni', password: 'Test@12345' })).status).toBe(423);
    await query("UPDATE users SET locked_until = NULL WHERE username = 'schmt_likoni'");
  });
});

describe('non-responder CSV export', () => {
  test('lists only non-responders, contains no survey answers, and is audited', async () => {
    const s = world.staff.D[0];
    await request(app).post('/api/staff/surveys').send({ identifier: s.pno, answers: validAnswers(world.fac.D) });
    const t = await login('admin');
    const res = await request(app).get(`/api/admin/non-responders.csv?facilityId=${world.fac.D.id}`).set(auth(t));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const rows = parseCsv(res.text);
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r['payroll no'])).not.toContain(s.pno);
    expect(Object.keys(rows[0])).toEqual(['payroll no', 'name', 'phone', 'facility', 'sub-county', 'cadre']);
    expect(res.text).not.toMatch(/staff_shortage|pharmacy|Include support staff/);
    const audit = (await query("SELECT * FROM audit_log WHERE action = 'export_non_responders'")).rows;
    expect(audit).toHaveLength(1);
  });

  test('CSV cells are protected against formula injection', () => {
    expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(cell('+254712345678')).toBe('+254712345678');
    expect(cell('-cmd')).toBe("'-cmd");
  });
});

describe('SMS adapter', () => {
  test('normalises Kenyan numbers', () => {
    expect(normaliseKenyanPhone('0712 345 678')).toBe('+254712345678');
    expect(normaliseKenyanPhone('254112345678')).toBe('+254112345678');
    expect(normaliseKenyanPhone('12345')).toBeNull();
  });

  test("Africa's Talking adapter sends the documented request shape", async () => {
    const calls = [];
    const original = global.fetch;
    global.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, json: async () => ({ SMSMessageData: { Recipients: [{ number: '+254712345678', status: 'Success', messageId: 'ATXid_1', cost: 'KES 0.8000' }] } }) };
    };
    try {
      const out = await providers.africastalking.send(['+254712345678'], 'Hello', { atUsername: 'sandbox', atApiKey: 'k', atSenderId: '', atSandbox: true });
      expect(calls[0].url).toBe('https://api.sandbox.africastalking.com/version1/messaging');
      expect(calls[0].opts.headers.apiKey).toBe('k');
      expect(calls[0].opts.body.get('to')).toBe('+254712345678');
      expect(out[0]).toMatchObject({ status: 'Success', messageId: 'ATXid_1' });
    } finally {
      global.fetch = original;
    }
  });

  test('reminders go only to non-responders (dry run)', async () => {
    const t = await login('admin');
    const res = await request(app).post('/api/admin/sms/reminders').set(auth(t)).send({ facilityId: world.fac.D.id, dryRun: true });
    expect(res.body.recipients).toBe(5);
  });
});
