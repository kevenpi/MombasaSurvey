'use strict';
const rateLimit = require('express-rate-limit');

const isTest = process.env.NODE_ENV === 'test' && !process.env.ENABLE_RATE_LIMIT_IN_TESTS;
const make = (windowMs, limit, message) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: () => isTest,
  handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message } }),
});

module.exports = {
  // Shared kiosk tablets sit behind one IP, so patient limits are generous but bounded.
  patientLimiter: make(10 * 60 * 1000, 40, 'Too many submissions from this device. Please wait a few minutes.'),
  verifyLimiter: make(15 * 60 * 1000, 30, 'Too many verification attempts. Please wait 15 minutes.'),
  loginLimiter: make(15 * 60 * 1000, 20, 'Too many login attempts. Please wait 15 minutes.'),
  syncLimiter: make(5 * 60 * 1000, 60, 'Sync is rate limited. It will retry automatically.'),
};
