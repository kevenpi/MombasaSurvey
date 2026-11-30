'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const ah = require('../middleware/asyncHandler');
const { signToken, authenticate } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/rateLimits');
const { AppError } = require('../services/errors');
const { query } = require('../db/pool');
const { audit } = require('../services/audit');

const router = express.Router();
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 10);

router.post('/login', loginLimiter, ah(async (req, res) => {
  const parsed = z.object({ username: z.string().trim().min(1).max(60), password: z.string().min(1).max(200) }).safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'VALIDATION', 'Username and password are required.');
  const { username, password } = parsed.data;
  const { rows } = await query('SELECT * FROM users WHERE lower(username) = lower($1)', [username]);
  const user = rows[0];
  const invalid = new AppError(401, 'INVALID_LOGIN', 'Incorrect username or password.');
  if (!user || !user.active) {
    await bcrypt.compare(password, DUMMY_HASH); // equalise response time for unknown users
    throw invalid;
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(423, 'ACCOUNT_LOCKED', `Account locked after repeated failures. Try again in ${LOCK_MINUTES} minutes.`);
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    const failed = user.failed_logins + 1;
    const lock = failed >= MAX_FAILED;
    await query(
      `UPDATE users SET failed_logins = $2,
              locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE NULL END
        WHERE id = $1`,
      [user.id, lock ? 0 : failed, lock, LOCK_MINUTES]
    );
    if (failed >= MAX_FAILED) await audit(user.id, 'account_locked', {});
    throw invalid;
  }
  await query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
  await audit(user.id, 'login', {});
  res.json({
    token: signToken(user),
    user: { id: user.id, username: user.username, name: user.full_name, role: user.role, subCounty: user.sub_county, facilityId: user.facility_id },
  });
}));

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

module.exports = router;
