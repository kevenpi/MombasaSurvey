'use strict';
const express = require('express');
const ah = require('../middleware/asyncHandler');
const { query } = require('../db/pool');
const { getActiveCycle } = require('../services/anonymizer');

const router = express.Router();

router.get('/health', ah(async (_req, res) => {
  await query('SELECT 1');
  res.json({ status: 'ok', time: new Date().toISOString() });
}));

router.get('/facilities', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT id, code, name, sub_county AS "subCounty", kephl_level AS "level", peer_tier AS "peerTier", is_rural AS "isRural"
       FROM facilities WHERE active ORDER BY name`
  );
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ facilities: rows });
}));

router.get('/cycle', ah(async (_req, res) => {
  const c = await getActiveCycle();
  res.json({ cycle: c ? { id: c.id, name: c.name, quarter: c.quarter, opensOn: c.opens_on, closesOn: c.closes_on } : null });
}));

module.exports = router;
