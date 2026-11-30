'use strict';
/**
 * Supply-Chain Fairness flags: in-charges or SCHMT log stockouts / broken equipment awaiting HQ.
 * Only SCHMT inspectors (for their sub-county) or county admins can VERIFY a flag; only verified
 * flags excuse failed equipment items in the scorecard.
 */
const express = require('express');
const { z } = require('zod');
const ah = require('../middleware/asyncHandler');
const { authenticate, requireRole } = require('../middleware/auth');
const { AppError } = require('../services/errors');
const v = require('../services/validation');
const { query } = require('../db/pool');
const { assertFacilityAccess, scopeFilter } = require('../services/scope');
const { audit } = require('../services/audit');

const router = express.Router();
router.use(authenticate);

const SELECT = `SELECT ff.id, ff.facility_id AS "facilityId", f.name AS "facilityName", f.sub_county AS "subCounty",
  ff.item_key AS "itemKey", ff.category, ff.description, ff.hq_reference AS "hqReference", ff.status,
  ff.reported_on AS "reportedOn", ff.verified_on AS "verifiedOn", ff.resolved_on AS "resolvedOn",
  ru.full_name AS "reportedBy", vu.full_name AS "verifiedBy"
  FROM fairness_flags ff JOIN facilities f ON f.id = ff.facility_id
  JOIN users ru ON ru.id = ff.reported_by LEFT JOIN users vu ON vu.id = ff.verified_by`;

router.get('/', ah(async (req, res) => {
  const scope = scopeFilter(req.user);
  const params = [...scope.params];
  let extra = '';
  if (req.query.status) { params.push(String(req.query.status)); extra += ` AND ff.status = $${params.length}::flag_status`; }
  if (req.query.facilityId) { params.push(Number(req.query.facilityId)); extra += ` AND ff.facility_id = $${params.length}`; }
  const { rows } = await query(`${SELECT} WHERE ${scope.sql}${extra} ORDER BY ff.created_at DESC LIMIT 300`, params);
  res.json({ flags: rows });
}));

router.post('/', requireRole('county_admin', 'schmt_inspector', 'facility_incharge'), ah(async (req, res) => {
  const r = v.parse(v.fairnessFlagSchema, req.body);
  if (!r.ok) throw new AppError(400, 'VALIDATION', 'Please complete the flag details.', r.errors);
  await assertFacilityAccess(req.user, r.data.facilityId);
  const d = r.data;
  const { rows } = await query(
    `INSERT INTO fairness_flags (facility_id, item_key, category, description, hq_reference, reported_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, status`,
    [d.facilityId, d.itemKey, d.category, d.description, d.hqReference, req.user.id]
  );
  await audit(req.user.id, 'fairness_flag_reported', { flagId: rows[0].id, facilityId: d.facilityId, itemKey: d.itemKey });
  res.status(201).json(rows[0]);
}));

async function loadFlag(id) {
  const { rows } = await query('SELECT * FROM fairness_flags WHERE id = $1', [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Flag not found.');
  return rows[0];
}

router.patch('/:id/verify', requireRole('county_admin', 'schmt_inspector'), ah(async (req, res) => {
  const body = z.object({ decision: z.enum(['verified', 'rejected']) }).safeParse(req.body);
  if (!body.success) throw new AppError(400, 'VALIDATION', 'decision must be verified or rejected.');
  const flag = await loadFlag(Number(req.params.id));
  await assertFacilityAccess(req.user, flag.facility_id);
  if (flag.status !== 'reported') throw new AppError(409, 'INVALID_STATE', `Flag is already ${flag.status}.`);
  if (flag.reported_by === req.user.id && req.user.role !== 'county_admin') {
    throw new AppError(403, 'SELF_VERIFY', 'A different inspector or a county admin must verify your own flag.');
  }
  await query('UPDATE fairness_flags SET status = $2, verified_by = $3, verified_on = CURRENT_DATE WHERE id = $1',
    [flag.id, body.data.decision, req.user.id]);
  await audit(req.user.id, `fairness_flag_${body.data.decision}`, { flagId: flag.id });
  res.json({ id: flag.id, status: body.data.decision });
}));

router.patch('/:id/resolve', requireRole('county_admin', 'schmt_inspector'), ah(async (req, res) => {
  const flag = await loadFlag(Number(req.params.id));
  await assertFacilityAccess(req.user, flag.facility_id);
  if (flag.status !== 'verified') throw new AppError(409, 'INVALID_STATE', 'Only verified flags can be resolved.');
  await query("UPDATE fairness_flags SET status = 'resolved', resolved_on = CURRENT_DATE WHERE id = $1", [flag.id]);
  await audit(req.user.id, 'fairness_flag_resolved', { flagId: flag.id });
  res.json({ id: flag.id, status: 'resolved' });
}));

module.exports = router;
