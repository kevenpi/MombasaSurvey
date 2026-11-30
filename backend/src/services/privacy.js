'use strict';
/**
 * Small-facility privacy guardrail (Module E).
 * Any facility with fewer than `threshold` (default 5) survey responses in a cycle has its
 * cadre breakdown, per-cadre statistics and free-text comments suppressed in analytics.
 * In facilities at/above the threshold, individual cadre cells below the threshold are suppressed too.
 */
const config = require('../config');

function maskFacilityBreakdown(row, threshold = config.privacyMinResponses) {
  if (row.totalResponses < threshold) {
    return {
      facilityId: row.facilityId,
      facilityName: row.facilityName,
      peerTier: row.peerTier,
      totalResponses: row.totalResponses,
      masked: true,
      maskReason: `Fewer than ${threshold} responses – cadre breakdown hidden to protect anonymity`,
      cadreBreakdown: null,
    };
  }
  // Small-cell suppression inside larger facilities: a cadre cell of 1–4 people would expose
  // those individuals' averages, so it is reported only as "fewer than threshold".
  const cadreBreakdown = Object.fromEntries(Object.entries(row.cadreBreakdown || {}).map(([cadre, cell]) => [
    cadre, cell.responses < threshold ? { masked: true } : cell,
  ]));
  return { ...row, cadreBreakdown, masked: false, maskReason: null };
}

function maskFacilities(rows, threshold = config.privacyMinResponses) {
  return rows.map((r) => maskFacilityBreakdown(r, threshold));
}

/** Free-text comments are only released for facilities at/above the threshold. */
function filterComments(comments, responseCountByFacility, threshold = config.privacyMinResponses) {
  return comments.filter((c) => (responseCountByFacility.get(c.facilityId) || 0) >= threshold);
}

module.exports = { maskFacilityBreakdown, maskFacilities, filterComments };
