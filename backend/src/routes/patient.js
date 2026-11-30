'use strict';
const express = require('express');
const ah = require('../middleware/asyncHandler');
const { patientLimiter } = require('../middleware/rateLimits');
const { AppError } = require('../services/errors');
const v = require('../services/validation');
const captcha = require('../services/captcha');
const { savePatientFeedback, spamCheck } = require('../services/patientFeedback');

const router = express.Router();

router.get('/challenge', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(captcha.createChallenge());
});

router.post('/feedback', patientLimiter, ah(async (req, res) => {
  const r = v.parse(v.patientSchema, req.body);
  if (!r.ok) throw new AppError(400, 'VALIDATION', 'Please answer all questions.', r.errors);
  if (spamCheck(r.data)) throw new AppError(400, 'SPAM_SUSPECTED', 'Submission rejected.');
  const ok = await captcha.verifyChallenge(r.data.captchaToken, r.data.captchaAnswer);
  if (!ok) throw new AppError(400, 'CAPTCHA_FAILED', 'Please tap the correct picture and try again.');
  res.status(201).json(await savePatientFeedback(r.data));
}));

module.exports = router;
