'use strict';
const express = require('express');
const ah = require('../middleware/asyncHandler');
const { authenticate, requireRole } = require('../middleware/auth');
const { AppError } = require('../services/errors');
const v = require('../services/validation');
const { query } = require('../db/pool');
const { assertFacilityAccess, scopeFilter } = require('../services/scope');
const { audit } = require('../services/audit');

const router = express.Router();
router.use(authenticate);

router.get('/', requireRole('county_admin', 'schmt_inspector', 'facility_incharge'), ah(async (req, res) => {
  const scope = scopeFilter(req.user);
  const params = [...scope.params];
  let extra = '';
  if (req.query.facilityId) { params.push(Number(req.query.facilityId)); extra = ` AND sc.facility_id = $${params.length}`; }
  const { rows } = await query(
    `SELECT sc.id, sc.facility_id AS "facilityId", f.name AS "facilityName", sc.visit_date AS "visitDate",
            sc.ipc_passed AS "ipcPassed", sc.ipc_total AS "ipcTotal", sc.equipment_passed AS "equipmentPassed",
            sc.equipment_total AS "equipmentTotal", sc.equipment_results AS "equipmentResults", sc.notes,
            u.full_name AS "inspector"
       FROM spot_checks sc JOIN facilities f ON f.id = sc.facility_id JOIN users u ON u.id = sc.inspector_id
      WHERE ${scope.sql}${extra} ORDER BY sc.visit_date DESC, sc.id DESC LIMIT 200`,
    params
  );
  res.json({ spotChecks: rows });
}));

router.post('/', requireRole('county_admin', 'schmt_inspector'), ah(async (req, res) => {
  const r = v.parse(v.spotCheckSchema, req.body);
  if (!r.ok) throw new AppError(400, 'VALIDATION', 'Complete every checklist item.', r.errors);
  const d = r.data;
  if (d.visitDate > new Date().toISOString().slice(0, 10)) throw new AppError(400, 'VALIDATION', 'Visit date cannot be in the future.');
  await assertFacilityAccess(req.user, d.facilityId);
  const ipcPassed = Object.values(d.ipc).filter(Boolean).length;
  const eqPassed = Object.values(d.equipment).filter(Boolean).length;
  const { rows } = await query(
    `INSERT INTO spot_checks (facility_id, inspector_id, visit_date, ipc_results, equipment_results,
       ipc_passed, ipc_total, equipment_passed, equipment_total, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [d.facilityId, req.user.id, d.visitDate, d.ipc, d.equipment, ipcPassed, Object.keys(d.ipc).length,
      eqPassed, Object.keys(d.equipment).length, d.notes]
  );
  await audit(req.user.id, 'spot_check_created', { spotCheckId: rows[0].id, facilityId: d.facilityId });
  res.status(201).json({
    id: rows[0].id,
    score: { ipcPassed, ipcTotal: Object.keys(d.ipc).length, equipmentPassed: eqPassed, equipmentTotal: Object.keys(d.equipment).length, total: ipcPassed + eqPassed, max: 35 },
    failedEquipment: Object.entries(d.equipment).filter(([, ok]) => !ok).map(([k]) => k),
  });
}));

module.exports = router;
