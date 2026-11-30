'use strict';
const { query } = require('../db/pool');

async function audit(userId, action, details = {}) {
  await query('INSERT INTO audit_log (user_id, action, details) VALUES ($1, $2, $3)', [userId || null, action, details]);
}

module.exports = { audit };
