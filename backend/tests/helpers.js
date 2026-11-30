'use strict';
const bcrypt = require('bcryptjs');
const request = require('supertest');
const { query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { openCycle } = require('../src/services/cycles');
const { createApp } = require('../src/app');

const app = createApp();
const PASSWORD = 'Test@12345';

/** Minimal deterministic world: 4 facilities, users, staff and an active cycle. */
async function resetWorld({ staffPerFacility = { A: 10, B: 10, C: 4, D: 6 } } = {}) {
  await migrate({ reset: true, log: () => {} });
  const fac = {};
  const defsF = { A: ['Alpha Dispensary', 'Kisauni', 2], B: ['Beta Health Centre', 'Kisauni', 3], C: ['Gamma Dispensary', 'Likoni', 2], D: ['Delta Sub-County Hospital', 'Likoni', 4] };
  for (const [k, [name, sub, level]] of Object.entries(defsF)) {
    fac[k] = (await query('INSERT INTO facilities (code, name, sub_county, kephl_level) VALUES ($1,$2,$3,$4) RETURNING *', [`T-${k}`, name, sub, level])).rows[0];
  }
  const hash = bcrypt.hashSync(PASSWORD, 4);
  const users = {};
  const mk = async (key, role, extra = {}) => {
    users[key] = (await query(
      'INSERT INTO users (username, password_hash, full_name, role, sub_county, facility_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [key, hash, key, role, extra.sub || null, extra.facilityId || null]
    )).rows[0];
  };
  await mk('admin', 'county_admin');
  await mk('schmt_kisauni', 'schmt_inspector', { sub: 'Kisauni' });
  await mk('schmt_kisauni2', 'schmt_inspector', { sub: 'Kisauni' });
  await mk('schmt_likoni', 'schmt_inspector', { sub: 'Likoni' });
  await mk('incharge_a', 'facility_incharge', { facilityId: fac.A.id });

  const staff = {};
  let n = 1;
  for (const [k, count] of Object.entries(staffPerFacility)) {
    staff[k] = [];
    for (let i = 0; i < count; i += 1) {
      const pno = `9${String(n).padStart(5, '0')}`;
      await query(
        'INSERT INTO eligible_staff (payroll_no, national_id, full_name, phone, facility_id, cadre) VALUES ($1,$2,$3,$4,$5,$6)',
        [pno, `2${String(n).padStart(7, '0')}`, `Staff Person ${n}`, `07999${String(n).padStart(5, '0')}`, fac[k].id, 'nurse']
      );
      staff[k].push({ pno, nid: `2${String(n).padStart(7, '0')}`, name: `Staff Person ${n}` });
      n += 1;
    }
  }
  await query("INSERT INTO eligible_staff (payroll_no, national_id, full_name, facility_id, cadre, active) VALUES ('INACTIVE1', '11111111', 'Retired Person', $1, 'nurse', FALSE)", [fac.A.id]);
  const cycle = await openCycle({ name: 'Test cycle', quarter: '2026-Q4', opensOn: '2026-10-01', closesOn: '2026-12-15' });
  return { fac, users, staff, cycle };
}

function validAnswers(facility, overrides = {}) {
  return {
    facilityId: facility.id,
    facilityLevel: `L${facility.kephl_level}`,
    cadre: 'nurse',
    tenure: '1to3',
    bottlenecks: ['staff_shortage', 'drug_stockouts'],
    delayPoints: ['pharmacy'],
    customerService: { cs_respect: 4, cs_explain: 5 },
    teamwork: { tw_support: 4, tw_fair_lead: 3 },
    serviceComment: 'Queues at pharmacy are long',
    safetyFrequency: { sf_hand_hygiene: 1, sf_med_errors: 0, sf_unsafe_waste: 2 },
    safetyCulture: { sc_no_blame: 4, sc_action: 3 },
    reportsMade: '1to2',
    safetyComment: null,
    motivators: ['training', 'certificate'],
    teamSplit: 'mostly_team',
    tierFairness: 'peer_tiers',
    metrics: ['patient_feedback', 'cleanliness'],
    distrust: ['favouritism'],
    nomination: { name: 'Jane Doe', role: 'support_staff', reason: 'Keeps wards spotless every day' },
    finalAdvice: 'Include support staff',
    language: 'en',
    ...overrides,
  };
}

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status}`);
  return res.body.token;
}

module.exports = { app, resetWorld, validAnswers, login, PASSWORD };
