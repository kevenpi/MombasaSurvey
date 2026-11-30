'use strict';
/**
 * Seeds a realistic demo dataset so the whole system works out of the box:
 *  - 49 facilities, 1 county admin, 6 SCHMT inspectors, 1 facility in-charge
 *  - ~2,500 eligible staff (P/Nos 100001…)
 *  - Previous quarter (closed) and current quarter (active) survey cycles, submitted through the REAL
 *    anonymiser. Dates are relative to today, so the demo works whenever you run it.
 *  - ~11,000 patient exit responses, SCHMT spot-checks, Supply-Chain Fairness flags
 *  - Computed quarterly scores for both quarters
 * Deterministic (seeded PRNG), safe to re-run: it wipes and recreates all data.
 */
const bcrypt = require('bcryptjs');
const { pool, query } = require('./pool');
const { migrate } = require('./migrate');
const facilitiesData = require('../data/facilities');
const defs = require('../services/definitions');
const { submitStaffSurvey } = require('../services/anonymizer');
const { openCycle } = require('../services/cycles');
const { computeAndStoreQuarter } = require('../services/scoreRepository');
const { quarterOf, previousQuarter, quarterBounds } = require('../services/scoring');

// ---------------------------------------------------------------- deterministic randomness
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261118);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const sample = (arr, n) => [...arr].sort(() => rand() - 0.5).slice(0, n);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const likert = (q) => clamp(Math.round(1 + 4 * q + (rand() - 0.5) * 2), 1, 5);

const FIRST = ['Amina', 'Baraka', 'Chausiku', 'Daudi', 'Esther', 'Fatuma', 'Grace', 'Hassan', 'Imani', 'Juma', 'Khadija', 'Lucy', 'Mwanaisha', 'Mohamed', 'Neema', 'Omar', 'Pendo', 'Rashid', 'Salim', 'Tumaini', 'Wanjiru', 'Zainabu', 'Kevin', 'Faith', 'Brian', 'Mercy'];
const LAST = ['Mwangi', 'Ochieng', 'Hamisi', 'Kazungu', 'Mohamed', 'Njeri', 'Otieno', 'Chengo', 'Kahindi', 'Swaleh', 'Mwinyi', 'Achieng', 'Katana', 'Baya', 'Ali', 'Wekesa', 'Karisa', 'Mbaruku'];
const name = () => `${pick(FIRST)} ${pick(LAST)}`;

const DEMO_PASSWORDS = {
  admin: 'Admin@2026!',
  schmt: 'Schmt@2026!',
  incharge: 'Incharge@2026!',
};

// Cadre mix by facility level (weights)
function cadreFor(level) {
  const clinical = level >= 4
    ? ['doctor', 'clinical_officer', 'nurse', 'nurse', 'nurse', 'lab_pharm_rad', 'lab_pharm_rad']
    : ['clinical_officer', 'nurse', 'nurse', 'nurse', 'lab_pharm_rad'];
  const support = ['records_admin', 'support_cleaner', 'support_security', 'support_driver', 'support_cook', 'support_casual'];
  return rand() < 0.65 ? pick(clinical) : pick(support);
}

function staffCount(level, nameStr) {
  if (nameStr === 'Mwakirunge Dispensary') return 6;
  if (nameStr === 'Mbuta Dispensary') return 7;
  return { 5: 600, 4: 150, 3: 50, 2: between(10, 22) }[level];
}

function buildAnswers(facility, quality, cadre) {
  const s = defs.survey;
  const lim = s.limits;
  const pickKeys = (list, n) => sample(list.map((o) => o.key), n);
  const keyed = (items, fn) => Object.fromEntries(items.map((i) => [i.key, fn()]));
  const wantsNomination = rand() < 0.35;
  const comment = (opts) => (rand() < 0.25 ? pick(opts) : null);
  return {
    facilityId: facility.id,
    facilityLevel: `L${facility.kephl_level}`,
    cadre,
    tenure: pick(s.tenure).key,
    bottlenecks: pickKeys(s.bottlenecks, between(1, lim.bottlenecksMax)),
    delayPoints: pickKeys(s.delayPoints, between(1, lim.delayPointsMax)),
    customerService: keyed(s.customerServiceItems, () => likert(quality)),
    teamwork: keyed(s.teamworkItems, () => likert(quality)),
    serviceComment: comment(['Patients wait too long at the pharmacy window.', 'Tunahitaji wafanyakazi zaidi wikendi.', 'Records desk opens late on Mondays.', 'Good teamwork in MCH this quarter.']),
    safetyFrequency: keyed(s.safetyFrequencyItems, () => clamp(Math.round(3 * (1 - quality) + (rand() - 0.5)), 0, 3)),
    safetyCulture: keyed(s.safetyCultureItems, () => likert(quality)),
    reportsMade: pick(quality > 0.7 ? ['1to2', '3to5', '6plus', '1to2'] : quality > 0.5 ? ['none', '1to2', '1to2'] : ['none', 'none', '1to2']),
    safetyComment: comment(['Sharps boxes run out before the monthly supply.', 'Glavu zinaisha haraka.', 'Near-miss reporting form is too long.']),
    motivators: pickKeys(s.motivators, between(1, lim.motivatorsMax)),
    teamSplit: pick(s.teamSplit).key,
    tierFairness: rand() < 0.75 ? 'peer_tiers' : pick(s.tierFairness).key,
    metrics: pickKeys(s.metrics, between(1, lim.metricsMax)),
    distrust: pickKeys(s.distrust, between(1, lim.distrustMax)),
    nomination: wantsNomination ? {
      name: name(),
      role: pick(s.nomineeRoles).key,
      reason: pick(['Always calm and kind with patients.', 'Covers extra shifts without complaint.', 'Keeps the wards spotless.', 'Anaelewesha wagonjwa kwa upole.', 'Trained the whole team on IPC.']),
    } : null,
    finalAdvice: comment(['Make the rewards fair for small dispensaries.', 'Include cleaners and security in awards.', 'Pay rewards on time.']),
    language: rand() < 0.4 ? 'sw' : 'en',
  };
}

function randomDate(start, end) {
  const s = new Date(`${start}T00:00:00Z`).getTime();
  const e = new Date(`${end}T00:00:00Z`).getTime();
  return new Date(s + rand() * (e - s)).toISOString().slice(0, 10);
}

const todayIso = () => new Date().toISOString().slice(0, 10);
const minDate = (a, b) => (a < b ? a : b);

async function seed({ log = console.log } = {}) {
  await migrate({ reset: true, log });
  log('Seeding facilities...');
  const facilities = [];
  for (let i = 0; i < facilitiesData.length; i += 1) {
    const [fname, sub, level, rural] = facilitiesData[i];
    const { rows } = await query(
      `INSERT INTO facilities (code, name, sub_county, kephl_level, is_rural) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [`MSA-${String(i + 1).padStart(3, '0')}`, fname, sub, level, rural]
    );
    facilities.push(rows[0]);
  }
  const byName = (n) => facilities.find((f) => f.name === n);

  log('Seeding users...');
  const hash = (p) => bcrypt.hashSync(p, 10);
  await query(`INSERT INTO users (username, password_hash, full_name, role, phone) VALUES ('admin', $1, 'County Health Admin', 'county_admin', '+254700000001')`, [hash(DEMO_PASSWORDS.admin)]);
  const subCounties = ['Changamwe', 'Jomvu', 'Kisauni', 'Likoni', 'Mvita', 'Nyali'];
  const inspectors = {};
  const schmtHash = hash(DEMO_PASSWORDS.schmt);
  for (const sc of subCounties) {
    const { rows } = await query(
      `INSERT INTO users (username, password_hash, full_name, role, sub_county) VALUES ($1, $2, $3, 'schmt_inspector', $4) RETURNING id`,
      [`schmt.${sc.toLowerCase()}`, schmtHash, `${sc} SCHMT Inspector`, sc]
    );
    inspectors[sc] = rows[0].id;
  }
  const mwakirunge = byName('Mwakirunge Dispensary');
  const { rows: inchargeRows } = await query(
    `INSERT INTO users (username, password_hash, full_name, role, facility_id) VALUES ('incharge.mwakirunge', $1, 'Mwakirunge Nurse In-Charge', 'facility_incharge', $2) RETURNING id`,
    [hash(DEMO_PASSWORDS.incharge), mwakirunge.id]
  );

  log('Seeding ~2,500 eligible staff...');
  // Demo accounts first so their P/Nos are memorable.
  const demo = [
    { pno: '100001', nid: '30000001', facility: byName('Coast General Teaching & Referral Hospital'), cadre: 'nurse', name: 'Demo Nurse (Coast General)' },
    { pno: '100002', nid: '30000002', facility: mwakirunge, cadre: 'clinical_officer', name: 'Demo Clinical Officer (Mwakirunge)' },
    { pno: '100003', nid: '30000003', facility: byName('Likoni Sub-County Hospital'), cadre: 'support_cleaner', name: 'Demo Cleaner (Likoni)' },
  ];
  const staff = demo.map((d) => ({ ...d, demo: true }));
  let counter = 4;
  for (const f of facilities) {
    const target = staffCount(f.kephl_level, f.name) - staff.filter((s) => s.facility.id === f.id).length;
    for (let i = 0; i < target; i += 1) {
      staff.push({ pno: String(100000 + counter), nid: String(30000000 + counter), facility: f, cadre: cadreFor(f.kephl_level), name: name() });
      counter += 1;
    }
  }
  for (let i = 0; i < staff.length; i += 500) {
    const chunk = staff.slice(i, i + 500);
    const vals = [];
    const params = [];
    chunk.forEach((s, j) => {
      const b = j * 6;
      vals.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`);
      // 0799 9xx xxx test range; NEVER point a live SMS key at seed data.
      params.push(s.pno, s.nid, s.name, `+2547999${String(i + j).padStart(5, '0')}`, s.facility.id, s.cadre);
    });
    await query(`INSERT INTO eligible_staff (payroll_no, national_id, full_name, phone, facility_id, cadre) VALUES ${vals.join(',')}`, params);
  }

  // Facility "quality" for the previous (PREV) and current (CUR) quarter. Some facilities jump sharply (Most Improved candidates).
  const quality = new Map();
  for (const f of facilities) {
    const q3 = 0.35 + rand() * 0.5;
    const jump = rand() < 0.2 ? 0.2 + rand() * 0.15 : (rand() - 0.5) * 0.1;
    quality.set(f.id, { PREV: q3, CUR: clamp(q3 + jump, 0.2, 0.97), turnoutPREV: 0.45 + rand() * 0.45, turnoutCUR: 0.45 + rand() * 0.45 });
  }
  quality.get(mwakirunge.id).turnoutCUR = 0.5; // -> 3 of 6 (excluding demo P/No) => privacy-masked & below 60%

  async function runCycle(cycleDef, key, endDate) {
    log(`Submitting ${cycleDef.quarter} staff surveys through the anonymiser...`);
    await openCycle(cycleDef);
    let n = 0;
    for (const f of facilities) {
      const q = quality.get(f.id);
      const members = staff.filter((s) => s.facility.id === f.id && !s.demo);
      const submitCount = f.id === mwakirunge.id && key === 'CUR' ? 3 : Math.round(members.length * q[`turnout${key}`]);
      for (const s of members.slice(0, submitCount)) {
        await submitStaffSurvey(
          { identifier: s.pno, answers: buildAnswers(f, q[key], s.cadre) },
          { submittedOn: randomDate(cycleDef.opensOn, endDate) }
        );
        n += 1;
      }
    }
    log(`  ${n} anonymous responses stored.`);
  }

  const today = todayIso();
  const CUR_Q = quarterOf(new Date());
  const PREV_Q = previousQuarter(CUR_Q);
  const cur = quarterBounds(CUR_Q);
  const prev = quarterBounds(PREV_Q);
  const addDays = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
  const lastDay = (b) => addDays(b.end, -1);
  const label = (q) => q.replace(/^(\d{4})-(Q\d)$/, '$2 $1');

  await runCycle({ name: `${label(PREV_Q)} Baseline Staff Survey`, quarter: PREV_Q, opensOn: prev.start, closesOn: lastDay(prev) }, 'PREV', lastDay(prev));
  await runCycle({ name: `${label(CUR_Q)} Staff Survey`, quarter: CUR_Q, opensOn: cur.start, closesOn: lastDay(cur) }, 'CUR', today);

  log('Seeding patient exit feedback...');
  const monthStarts = (b) => b.months.map((m) => `${m}-01`);
  const months = [
    ...monthStarts(prev).map((start, i, arr) => ({ key: 'PREV', start, end: arr[i + 1] || prev.end })),
    ...monthStarts(cur).map((start, i, arr) => ({ key: 'CUR', start, end: minDate(arr[i + 1] || cur.end, addDays(today, 1)) })),
  ].filter((m) => m.start <= today);
  const deps = defs.survey.departments.map((d) => d.key);
  const patientRows = [];
  for (const f of facilities) {
    const q = quality.get(f.id);
    for (const m of months) {
      if (m.end <= m.start) continue;
      const base = { 5: 120, 4: 70, 3: 42, 2: between(22, 45) }[f.kephl_level];
      const days = (new Date(m.end) - new Date(m.start)) / 864e5;
      const count = Math.max(1, Math.round(base * Math.min(1, days / 30)));
      for (let i = 0; i < count; i += 1) {
        const ts = new Date(new Date(`${m.start}T05:00:00Z`).getTime() + rand() * (new Date(m.end) - new Date(m.start) - 864e5 / 2));
        patientRows.push([f.id, likert(q[m.key]), likert(q[m.key] - 0.05), [pick(deps)], rand() < 0.1 ? 'Asante kwa huduma nzuri' : null, rand() < 0.5 ? 'sw' : 'en', ts.toISOString()]);
      }
    }
  }
  for (let i = 0; i < patientRows.length; i += 1000) {
    const chunk = patientRows.slice(i, i + 1000);
    const params = [];
    const vals = chunk.map((r, j) => {
      params.push(...r);
      const b = j * 7;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7})`;
    });
    await query(`INSERT INTO patient_feedback (facility_id, courtesy_rating, clarity_rating, departments, comment, language, submitted_at) VALUES ${vals.join(',')}`, params);
  }
  log(`  ${patientRows.length} patient responses stored.`);

  log('Seeding SCHMT spot-checks and Supply-Chain Fairness flags...');
  // Verified HQ-delay flag at Mwakirunge: oxygen concentrator broken since early October.
  await query(
    `INSERT INTO fairness_flags (facility_id, item_key, category, description, hq_reference, status, reported_by, reported_on, verified_by, verified_on)
     VALUES ($1, 'eq_oxygen', 'broken_equipment', 'Oxygen concentrator broken; repair requested from County HQ biomedical unit.', 'BME-0412', 'verified', $2, $4, $3, $5)`,
    [mwakirunge.id, inchargeRows[0].id, inspectors.Kisauni, minDate(addDays(cur.start, 2), today), minDate(addDays(cur.start, 5), today)]
  );
  await query(
    `INSERT INTO fairness_flags (facility_id, item_key, category, description, hq_reference, status, reported_by, reported_on)
     VALUES ($1, 'eq_rdt_kits', 'stockout', 'Malaria RDT kits stocked out; order pending at KEMSA/County store.', 'REQ-1187', 'reported', $2, $3)`,
    [mwakirunge.id, inchargeRows[0].id, today]
  );

  const ipcKeys = defs.ipcKeys;
  const eqKeys = defs.equipmentKeys;
  const checkPeriods = [
    { key: 'PREV', start: prev.start, end: lastDay(prev) },
    { key: 'CUR', start: cur.start, end: today },
  ];
  for (const f of facilities) {
    const q = quality.get(f.id);
    for (const p of checkPeriods) {
      if (p.key === 'CUR' && byName('Shonda Dispensary').id === f.id) continue; // demo: no visit this quarter
      const visits = f.kephl_level >= 4 ? 2 : 1;
      for (let v = 0; v < visits; v += 1) {
        const ipc = Object.fromEntries(ipcKeys.map((k) => [k, rand() < q[p.key] + 0.1]));
        const eq = Object.fromEntries(eqKeys.map((k) => [k, rand() < q[p.key] + 0.15]));
        if (f.id === mwakirunge.id && p.key === 'CUR') {
          // Fixed demo visit (used in the setup guide): 13/15 equipment items pass;
          // oxygen fails but is excused by the verified flag -> 13/14 x 10 = 9.29 points.
          for (const k of eqKeys) eq[k] = true;
          eq.eq_oxygen = false;
          eq.eq_rdt_kits = false;
        }
        const visitDate = f.id === mwakirunge.id && p.key === 'CUR' ? minDate(addDays(cur.start, 19), today) : randomDate(p.start, p.end);
        await query(
          `INSERT INTO spot_checks (facility_id, inspector_id, visit_date, ipc_results, equipment_results, ipc_passed, ipc_total, equipment_passed, equipment_total, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [f.id, inspectors[f.sub_county], visitDate, ipc, eq, Object.values(ipc).filter(Boolean).length, ipcKeys.length,
            Object.values(eq).filter(Boolean).length, eqKeys.length, 'Seeded unannounced visit']
        );
      }
    }
  }

  log('Computing quarterly scores...');
  await computeAndStoreQuarter(PREV_Q, { asOf: cur.start });
  await computeAndStoreQuarter(CUR_Q);
  log('Seed complete.');
  log('');
  log('  Admin login ........ admin / Admin@2026!');
  log('  SCHMT login ........ schmt.kisauni / Schmt@2026!   (also schmt.likoni, schmt.mvita, ...)');
  log('  In-charge login .... incharge.mwakirunge / Incharge@2026!');
  log('  Staff P/Nos ........ 100001 (Coast General), 100002 (Mwakirunge – rural), 100003 (Likoni)');
}

module.exports = { seed, DEMO_PASSWORDS };

if (require.main === module) {
  const t = Date.now();
  seed()
    .then(() => { console.log(`(took ${Math.round((Date.now() - t) / 1000)}s)`); return pool.end(); })
    .catch((err) => { console.error(err); process.exit(1); });
}
