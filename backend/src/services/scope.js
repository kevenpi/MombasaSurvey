'use strict';
const { query } = require('../db/pool');
const { AppError } = require('./errors');

/** RBAC data scope: admins see all, SCHMT their sub-county, in-charges their facility. */
async function assertFacilityAccess(user, facilityId) {
  const { rows } = await query('SELECT id, sub_county FROM facilities WHERE id = $1', [facilityId]);
  const f = rows[0];
  if (!f) throw new AppError(404, 'NOT_FOUND', 'Facility not found.');
  if (user.role === 'county_admin') return f;
  if (user.role === 'schmt_inspector' && f.sub_county === user.subCounty) return f;
  if (user.role === 'facility_incharge' && f.id === user.facilityId) return f;
  throw new AppError(403, 'OUT_OF_SCOPE', 'This facility is outside your assigned area.');
}

/** SQL fragment + params restricting a facilities alias `f` to the user's scope. */
function scopeFilter(user, startIndex = 1) {
  if (user.role === 'schmt_inspector') return { sql: `f.sub_county = $${startIndex}`, params: [user.subCounty] };
  if (user.role === 'facility_incharge') return { sql: `f.id = $${startIndex}`, params: [user.facilityId] };
  return { sql: 'TRUE', params: [] };
}

module.exports = { assertFacilityAccess, scopeFilter };
