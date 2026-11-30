'use strict';
const express = require('express');
const ah = require('../middleware/asyncHandler');
const { verifyLimiter } = require('../middleware/rateLimits');
const { AppError } = require('../services/errors');
const v = require('../services/validation');
const { verifyStaff, submitStaffSurvey } = require('../services/anonymizer');

const router = express.Router();

router.post('/verify', verifyLimiter, ah(async (req, res) => {
  const r = v.parse(v.identifierSchema, req.body && req.body.identifier);
  if (!r.ok) throw new AppError(400, 'VALIDATION', 'Enter a valid Payroll Number or National ID.');
  res.json(await verifyStaff(r.data));
}));

router.post('/surveys', verifyLimiter, ah(async (req, res) => {
  const r = v.parse(v.staffSubmissionSchema, req.body);
  if (!r.ok) throw new AppError(400, 'VALIDATION', 'Some answers are missing or invalid.', r.errors);
  const result = await submitStaffSurvey(r.data);
  res.status(201).json(result);
}));

module.exports = router;
