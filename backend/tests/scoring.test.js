'use strict';
/**
 * Module D: 100-point rubric maths, Most Improved bonus, eligibility gates,
 * Supply-Chain Fairness adjustment and No-Repeat Lockout.
 */
const s = require('../src/services/scoring');

const perfectInput = () => ({
  patient: { count: 120, avgCourtesy: 5, avgClarity: 5, complaintRate: 0 },
  monthlyPatientCounts: [40, 40, 40],
  spotChecks: [{ ipcPassed: 20, ipcTotal: 20, equipmentPassed: 15, equipmentTotal: 15, excusedFailures: 0 }],
  staff: { eligible: 10, submitted: 10, teamworkAvg: 5, meanReports: 2 },
  previousBase: null,
});

describe('component maths', () => {
  test('a perfect facility earns 90 base points (bonus is the remaining 10)', () => {
    const r = s.computeFacilityScore(perfectInput());
    expect(r.components).toEqual({ patientRating: 20, complaintWait: 15, ipc: 15, equipment: 10, safetyReporting: 10, teamwork: 10, turnout: 10 });
    expect(r.sections).toEqual({ customerService: 35, patientSafety: 35, teamworkTurnout: 20 });
    expect(r.base).toBe(90);
    expect(r.total).toBe(90);
  });

  test('patient points: courtesy 4.0 -> 15/20; clarity 3.0 & 20% complaints -> 3.75 + 6 = 9.75/15', () => {
    expect(s.patientPoints({ count: 50, avgCourtesy: 4, avgClarity: 3, complaintRate: 0.2 }))
      .toEqual({ patientRating: 15, complaintWait: 9.75 });
  });

  test('no patient responses scores zero, never NaN', () => {
    expect(s.patientPoints({ count: 0 })).toEqual({ patientRating: 0, complaintWait: 0 });
  });

  test('spot-checks are averaged across visits', () => {
    const r = s.spotCheckPoints([
      { ipcPassed: 20, ipcTotal: 20, equipmentPassed: 15, equipmentTotal: 15 },
      { ipcPassed: 10, ipcTotal: 20, equipmentPassed: 9, equipmentTotal: 15 },
    ]);
    expect(r.ipc).toBe(11.25); // mean(1, .5) * 15
    expect(r.equipment).toBe(8); // mean(1, .6) * 10
  });

  test('turnout, teamwork and safety-reporting points', () => {
    expect(s.staffPoints({ eligible: 20, submitted: 13, teamworkAvg: 3, meanReports: 1 }))
      .toEqual({ turnoutRate: 0.65, turnout: 6.5, teamwork: 5, safetyReporting: 5 });
    expect(s.staffPoints({ eligible: 0, submitted: 0 }).turnout).toBe(0);
    expect(s.staffPoints({ eligible: 5, submitted: 9 }).turnoutRate).toBe(1); // capped
  });
});

describe('Supply-Chain Fairness adjustment', () => {
  const failingOxygen = { ipcPassed: 20, ipcTotal: 20, equipmentPassed: 14, equipmentTotal: 15 };

  test('an unexcused failure costs equipment points', () => {
    expect(s.spotCheckPoints([{ ...failingOxygen, excusedFailures: 0 }]).equipment).toBe(9.33);
  });

  test('a failure covered by a verified HQ-delay flag is removed from the denominator', () => {
    expect(s.spotCheckPoints([{ ...failingOxygen, excusedFailures: 1 }]).equipment).toBe(10);
  });

  test('partial excuse: 10 passed, 5 failed of which 3 excused -> 10/12', () => {
    expect(s.equipmentFraction({ equipmentPassed: 10, equipmentTotal: 15, excusedFailures: 3 })).toBeCloseTo(10 / 12, 6);
  });

  test('if every item is excused the facility is not penalised', () => {
    expect(s.equipmentFraction({ equipmentPassed: 0, equipmentTotal: 2, excusedFailures: 2 })).toBe(1);
  });

  test('fairness flags never touch the IPC component', () => {
    const r = s.spotCheckPoints([{ ipcPassed: 10, ipcTotal: 20, equipmentPassed: 15, equipmentTotal: 15, excusedFailures: 5 }]);
    expect(r.ipc).toBe(7.5);
  });
});

describe('Most Improved bonus (>= 10%)', () => {
  test('exactly 10% improvement earns the 10-point bonus', () => {
    expect(s.improvementBonus(55, 50)).toEqual({ improvementPct: 10, bonus: 10 });
  });
  test('9.98% improvement does not', () => {
    expect(s.improvementBonus(54.99, 50)).toEqual({ improvementPct: 9.98, bonus: 0 });
  });
  test('no previous quarter means no bonus', () => {
    expect(s.improvementBonus(70, null)).toEqual({ improvementPct: null, bonus: 0 });
    expect(s.improvementBonus(70, 0).bonus).toBe(0);
  });
  test('bonus is added to total and capped at 100', () => {
    const input = perfectInput();
    input.previousBase = 60; // 90 vs 60 = +50%
    const r = s.computeFacilityScore(input);
    expect(r.bonus).toBe(10);
    expect(r.total).toBe(100);
  });
  test('a decline yields a negative percentage and no bonus', () => {
    expect(s.improvementBonus(45, 50)).toEqual({ improvementPct: -10, bonus: 0 });
  });
});

describe('eligibility gates', () => {
  test('60% turnout is eligible, 59% is not', () => {
    const ok = perfectInput(); ok.staff = { ...ok.staff, eligible: 100, submitted: 60 };
    const bad = perfectInput(); bad.staff = { ...bad.staff, eligible: 100, submitted: 59 };
    expect(s.computeFacilityScore(ok).eligible).toBe(true);
    const r = s.computeFacilityScore(bad);
    expect(r.eligible).toBe(false);
    expect(r.ineligibleReasons[0]).toMatch(/59\.0% is below the 60% minimum/);
  });

  test('30 patient responses in every month is eligible; any month with 29 is not', () => {
    const ok = perfectInput(); ok.monthlyPatientCounts = [30, 31, 45];
    const bad = perfectInput(); bad.monthlyPatientCounts = [45, 29, 60];
    expect(s.computeFacilityScore(ok).eligible).toBe(true);
    const r = s.computeFacilityScore(bad);
    expect(r.eligible).toBe(false);
    expect(r.minMonthlyPatient).toBe(29);
  });

  test('ineligible facilities still get a score (for coaching) but no award', () => {
    const a = { facilityId: 1, peerTier: 1, ...s.computeFacilityScore({ ...perfectInput(), monthlyPatientCounts: [5] }) };
    const b = { facilityId: 2, peerTier: 1, total: 50, eligible: true, bonus: 0 };
    s.assignAwards([a, b]);
    expect(a.total).toBe(90);
    expect(a.award).toBeNull();
    expect(b.award).toBe('top_scoring');
  });

  test('missing spot-check is noted', () => {
    const r = s.computeFacilityScore({ ...perfectInput(), spotChecks: [] });
    expect(r.notes[0]).toMatch(/No SCHMT spot-check/);
    expect(r.components.ipc).toBe(0);
  });
});

describe('awards, tiers and No-Repeat Lockout', () => {
  const mk = (facilityId, peerTier, total, extra = {}) => ({ facilityId, peerTier, total, eligible: true, bonus: 0, improvementPct: 0, ...extra });

  test('Top Scoring is awarded per peer tier, not county-wide', () => {
    const scores = [mk(1, 1, 70), mk(2, 1, 60), mk(3, 3, 95), mk(4, 2, 80)];
    s.assignAwards(scores);
    expect(scores.filter((x) => x.award === 'top_scoring').map((x) => x.facilityId).sort()).toEqual([1, 3, 4]);
  });

  test("last quarter's Top Scorer is locked out; the runner-up wins", () => {
    const scores = [mk(1, 1, 90), mk(2, 1, 80)];
    s.assignAwards(scores, new Set([1]));
    expect(scores[0]).toMatchObject({ facilityId: 1, lockedOut: true, award: null, tierRank: 1 });
    expect(scores[1]).toMatchObject({ facilityId: 2, award: 'top_scoring' });
  });

  test('Most Improved goes to the largest eligible % gain other than the Top Scorer', () => {
    const scores = [
      mk(1, 2, 90, { bonus: 10, improvementPct: 12 }),
      mk(2, 2, 70, { bonus: 10, improvementPct: 40 }),
      mk(3, 2, 75, { bonus: 10, improvementPct: 20, eligible: false }),
    ];
    s.assignAwards(scores);
    expect(scores.find((x) => x.facilityId === 1).award).toBe('top_scoring');
    expect(scores.find((x) => x.facilityId === 2).award).toBe('most_improved');
    expect(scores.find((x) => x.facilityId === 3).award).toBeNull();
  });
});

describe('quarter helpers', () => {
  test('bounds and previous quarter', () => {
    expect(s.quarterBounds('2026-Q4')).toEqual({ start: '2026-10-01', end: '2027-01-01', months: ['2026-10', '2026-11', '2026-12'] });
    expect(s.previousQuarter('2026-Q1')).toBe('2025-Q4');
    expect(s.previousQuarter('2026-Q4')).toBe('2026-Q3');
  });
  test('only completed months count toward the patient-volume rule', () => {
    expect(s.elapsedMonths('2026-Q4', '2026-11-18')).toEqual(['2026-10']);
    expect(s.elapsedMonths('2026-Q4', '2026-10-05')).toEqual(['2026-10']);
    expect(s.elapsedMonths('2026-Q4', '2027-01-01')).toEqual(['2026-10', '2026-11', '2026-12']);
  });
});
