'use strict';
/**
 * Offline sync endpoint. The PWA queues submissions in IndexedDB while offline and POSTs them here
 * in batches when connectivity returns. Each item gets its own outcome so one bad item never blocks
 * the rest of the queue:
 *   accepted  -> remove from queue
 *   duplicate -> remove from queue (already submitted / replayed)
 *   rejected  -> remove from queue, show the user why (not eligible, invalid)
 *   retry     -> keep in queue (server busy / no active cycle yet)
 */
const express = require('express');
const { z } = require('zod');
const ah = require('../middleware/asyncHandler');
const { syncLimiter } = require('../middleware/rateLimits');
const { AppError } = require('../services/errors');
const v = require('../services/validation');
const { submitStaffSurvey } = require('../services/anonymizer');
const { savePatientFeedback, spamCheck } = require('../services/patientFeedback');

const router = express.Router();
const MAX_ITEMS = 50;

const batchSchema = z.object({
  items: z.array(z.object({
    type: z.enum(['staff_survey', 'patient_feedback']),
    clientSubmissionId: z.string().uuid(),
    queuedAt: z.number().optional(),
    payload: z.record(z.string(), z.any()),
  })).min(1).max(MAX_ITEMS),
});

function outcomeFromError(err) {
  if (err instanceof AppError) {
    if (err.code === 'ALREADY_SUBMITTED') return { status: 'duplicate', code: err.code, message: err.message };
    if (err.status === 423 || err.status >= 500) return { status: 'retry', code: err.code, message: err.message };
    return { status: 'rejected', code: err.code, message: err.message };
  }
  return { status: 'retry', code: 'INTERNAL', message: 'Temporary server error' };
}

async function processItem(item) {
  if (item.type === 'staff_survey') {
    const r = v.parse(v.staffSubmissionSchema, { ...item.payload, clientSubmissionId: item.clientSubmissionId });
    if (!r.ok) return { status: 'rejected', code: 'VALIDATION', message: 'Invalid answers', details: r.errors };
    await submitStaffSurvey(r.data);
    return { status: 'accepted' };
  }
  const r = v.parse(v.patientSchema, { ...item.payload, clientSubmissionId: item.clientSubmissionId });
  if (!r.ok) return { status: 'rejected', code: 'VALIDATION', message: 'Invalid answers', details: r.errors };
  if (spamCheck(r.data)) return { status: 'rejected', code: 'SPAM_SUSPECTED', message: 'Submission rejected' };
  // Offline kiosks cannot fetch a CAPTCHA; these rows are flagged via_offline_sync for audit.
  const queuedAt = item.queuedAt && item.queuedAt < Date.now() && item.queuedAt > Date.now() - 30 * 864e5
    ? new Date(item.queuedAt).toISOString() : undefined;
  await savePatientFeedback(r.data, { viaOfflineSync: true, submittedAt: queuedAt });
  return { status: 'accepted' };
}

router.post('/', syncLimiter, ah(async (req, res) => {
  const parsed = batchSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'VALIDATION', `Send 1–${MAX_ITEMS} queued items.`);
  const results = [];
  for (const item of parsed.data.items) {
    let outcome;
    try {
      outcome = await processItem(item);
    } catch (err) {
      outcome = outcomeFromError(err);
    }
    results.push({ clientSubmissionId: item.clientSubmissionId, ...outcome });
  }
  res.json({ results });
}));

module.exports = router;
