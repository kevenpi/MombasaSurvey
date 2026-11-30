'use strict';
/**
 * Module D – 100-point facility scorecard.
 *
 *  Customer Service & Patient Experience ........ 35
 *    Patient exit ratings (staff courtesy) ........ 20  = (avgCourtesy-1)/4 * 20
 *    Complaint / wait-time metrics ............... 15  = 7.5*(avgClarity-1)/4 + 7.5*(1-complaintRate)
 *  Patient Safety & Hygiene ...................... 35
 *    SCHMT IPC checklist ......................... 15  = mean(ipcPassed/ipcTotal) * 15
 *    Equipment / triage readiness ................ 10  = mean(eqPassed/(eqTotal - excused)) * 10
 *        (excused = failed items covered by a verified Supply-Chain Fairness flag)
 *    Staff safety-reporting volume ............... 10  = min(1, meanReportsPerRespondent / 2) * 10
 *  Staff Teamwork & Turnout ...................... 20
 *    Teamwork Likert score ....................... 10  = (avgTeamwork-1)/4 * 10
 *    Survey turnout .............................. 10  = min(1, submitted/eligible) * 10
 *  Most Improved bonus ........................... 10  if base >= 1.10 * previous quarter base
 *
 *  Award eligibility: turnout >= 60% AND >= 30 patient responses in every completed month of the quarter.
 *  No-Repeat Lockout: last quarter's Top Scoring facility in a tier cannot take Top Scoring again.
 */

const RUBRIC = Object.freeze({
  PATIENT_RATING_MAX: 20,
  COMPLAINT_WAIT_MAX: 15,
  IPC_MAX: 15,
  EQUIPMENT_MAX: 10,
  SAFETY_REPORTING_MAX: 10,
  TEAMWORK_MAX: 10,
  TURNOUT_MAX: 10,
  IMPROVED_BONUS: 10,
  IMPROVEMENT_THRESHOLD: 0.10,
  MIN_TURNOUT: 0.60,
  MIN_MONTHLY_PATIENT: 30,
  COMPLAINT_RATING_MAX: 2,       // a rating of 1 or 2 on either question counts as a complaint
  SAFETY_REPORTS_TARGET: 2,      // mean reports/respondent that earns full reporting points
});

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const clamp01 = (n) => Math.max(0, Math.min(1, n));
const likertToFraction = (avg) => clamp01((avg - 1) / 4);

function patientPoints({ count = 0, avgCourtesy = null, avgClarity = null, complaintRate = 0 } = {}) {
  if (!count || avgCourtesy == null || avgClarity == null) return { patientRating: 0, complaintWait: 0 };
  const half = RUBRIC.COMPLAINT_WAIT_MAX / 2;
  return {
    patientRating: r2(likertToFraction(avgCourtesy) * RUBRIC.PATIENT_RATING_MAX),
    complaintWait: r2(likertToFraction(avgClarity) * half + (1 - clamp01(complaintRate)) * half),
  };
}

/**
 * checks: [{ ipcPassed, ipcTotal, equipmentPassed, equipmentTotal, excusedFailures }]
 * excusedFailures = number of FAILED equipment items covered by a verified fairness flag.
 */
function equipmentFraction({ equipmentPassed, equipmentTotal, excusedFailures = 0 }) {
  const denominator = equipmentTotal - excusedFailures;
  if (denominator <= 0) return 1; // every failure was an HQ delay -> no penalty
  return clamp01(equipmentPassed / denominator);
}

function spotCheckPoints(checks = []) {
  if (!checks.length) return { ipc: 0, equipment: 0, noSpotCheck: true };
  const ipcAvg = checks.reduce((s, c) => s + (c.ipcTotal ? c.ipcPassed / c.ipcTotal : 0), 0) / checks.length;
  const eqAvg = checks.reduce((s, c) => s + equipmentFraction(c), 0) / checks.length;
  return {
    ipc: r2(clamp01(ipcAvg) * RUBRIC.IPC_MAX),
    equipment: r2(eqAvg * RUBRIC.EQUIPMENT_MAX),
    noSpotCheck: false,
  };
}

function staffPoints({ eligible = 0, submitted = 0, teamworkAvg = null, meanReports = null } = {}) {
  const turnoutRate = eligible > 0 ? clamp01(submitted / eligible) : 0;
  return {
    turnoutRate: Math.round(turnoutRate * 10000) / 10000,
    turnout: r2(turnoutRate * RUBRIC.TURNOUT_MAX),
    teamwork: teamworkAvg == null ? 0 : r2(likertToFraction(teamworkAvg) * RUBRIC.TEAMWORK_MAX),
    safetyReporting: meanReports == null ? 0
      : r2(clamp01(meanReports / RUBRIC.SAFETY_REPORTS_TARGET) * RUBRIC.SAFETY_REPORTING_MAX),
  };
}

function improvementBonus(base, previousBase) {
  if (previousBase == null || previousBase <= 0) return { improvementPct: null, bonus: 0 };
  const improvement = (base - previousBase) / previousBase;
  const qualifies = base - previousBase >= RUBRIC.IMPROVEMENT_THRESHOLD * previousBase - 1e-9;
  return { improvementPct: r2(improvement * 100), bonus: qualifies ? RUBRIC.IMPROVED_BONUS : 0 };
}

/**
 * input = { patient, spotChecks, staff, previousBase, monthlyPatientCounts: number[] }
 */
function computeFacilityScore(input) {
  const p = patientPoints(input.patient);
  const s = spotCheckPoints(input.spotChecks);
  const st = staffPoints(input.staff);

  const base = r2(p.patientRating + p.complaintWait + s.ipc + s.equipment + st.safetyReporting + st.teamwork + st.turnout);
  const { improvementPct, bonus } = improvementBonus(base, input.previousBase);
  const total = r2(Math.min(100, base + bonus));

  const monthly = input.monthlyPatientCounts && input.monthlyPatientCounts.length ? input.monthlyPatientCounts : [0];
  const minMonthly = Math.min(...monthly);
  const reasons = [];
  if (st.turnoutRate < RUBRIC.MIN_TURNOUT) {
    reasons.push(`Staff turnout ${(st.turnoutRate * 100).toFixed(1)}% is below the 60% minimum`);
  }
  if (minMonthly < RUBRIC.MIN_MONTHLY_PATIENT) {
    reasons.push(`Only ${minMonthly} patient exit responses in a month (minimum 30/month)`);
  }
  const notes = [];
  if (s.noSpotCheck) notes.push('No SCHMT spot-check recorded this quarter (safety checklist points = 0)');

  return {
    components: {
      patientRating: p.patientRating,
      complaintWait: p.complaintWait,
      ipc: s.ipc,
      equipment: s.equipment,
      safetyReporting: st.safetyReporting,
      teamwork: st.teamwork,
      turnout: st.turnout,
    },
    sections: {
      customerService: r2(p.patientRating + p.complaintWait),
      patientSafety: r2(s.ipc + s.equipment + st.safetyReporting),
      teamworkTurnout: r2(st.teamwork + st.turnout),
    },
    base,
    improvementPct,
    bonus,
    total,
    turnoutRate: st.turnoutRate,
    minMonthlyPatient: minMonthly,
    eligible: reasons.length === 0,
    ineligibleReasons: reasons,
    notes,
  };
}

/**
 * scores: [{ facilityId, peerTier, total, eligible, bonus, improvementPct }]
 * previousTopIds: Set of facility IDs that won Top Scoring last quarter (lockout).
 * Returns the same objects with tierRank, lockedOut, award set.
 * Most Improved goes to the eligible bonus-earner with the largest % gain who is not the Top Scorer.
 */
function assignAwards(scores, previousTopIds = new Set()) {
  const byTier = new Map();
  for (const s of scores) {
    s.lockedOut = previousTopIds.has(s.facilityId);
    s.award = null;
    if (!byTier.has(s.peerTier)) byTier.set(s.peerTier, []);
    byTier.get(s.peerTier).push(s);
  }
  for (const list of byTier.values()) {
    list.sort((a, b) => b.total - a.total || a.facilityId - b.facilityId);
    list.forEach((s, i) => { s.tierRank = i + 1; });
    const top = list.find((s) => s.eligible && !s.lockedOut);
    if (top) top.award = 'top_scoring';
    const improved = list
      .filter((s) => s.eligible && s.bonus > 0 && s !== top)
      .sort((a, b) => b.improvementPct - a.improvementPct || b.total - a.total)[0];
    if (improved) improved.award = 'most_improved';
  }
  return scores;
}

// ------------------------------------------------------------------ quarter helpers
function quarterBounds(quarter) {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!m) throw new Error(`Invalid quarter ${quarter}`);
  const year = Number(m[1]);
  const q = Number(m[2]);
  const startMonth = (q - 1) * 3; // 0-based
  const pad = (n) => String(n).padStart(2, '0');
  const months = [0, 1, 2].map((i) => `${year}-${pad(startMonth + i + 1)}`);
  const start = `${year}-${pad(startMonth + 1)}-01`;
  const endDate = new Date(Date.UTC(year, startMonth + 3, 1));
  const end = endDate.toISOString().slice(0, 10); // exclusive
  return { start, end, months };
}

function previousQuarter(quarter) {
  const [y, q] = quarter.split('-Q').map(Number);
  return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
}

function quarterOf(date = new Date()) {
  return `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
}

/**
 * Months used for the ">= 30 patient responses per month" rule: every month of the quarter that is
 * fully complete on asOf (YYYY-MM-DD). Mid-way through the first month we evaluate that month alone.
 */
function elapsedMonths(quarter, asOf) {
  const { months } = quarterBounds(quarter);
  const complete = months.filter((m) => {
    const [y, mo] = m.split('-').map(Number);
    const firstOfNext = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10);
    return firstOfNext <= asOf;
  });
  return complete.length ? complete : [months[0]];
}

module.exports = {
  RUBRIC, patientPoints, spotCheckPoints, equipmentFraction, staffPoints, improvementBonus,
  computeFacilityScore, assignAwards, quarterBounds, previousQuarter, quarterOf, elapsedMonths, r2,
};
