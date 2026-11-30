'use strict';
const { withTransaction } = require('../db/pool');
const { AppError } = require('./errors');
const { sha256 } = require('./anonymizer');

const MIN_FILL_MS = 3000;

/** Spam heuristics shared by live and offline-synced submissions. */
function spamCheck(data, now = Date.now()) {
  if (data.website) return 'honeypot';
  if (data.startedAt && now - data.startedAt < MIN_FILL_MS && data.startedAt <= now) return 'too_fast';
  return null;
}

async function savePatientFeedback(data, { viaOfflineSync = false, submittedAt } = {}) {
  return withTransaction(async (client) => {
    const idem = data.clientSubmissionId ? sha256(`patient:${data.clientSubmissionId}`) : null;
    if (idem) {
      const prior = await client.query('SELECT 1 FROM sync_idempotency WHERE key_hash = $1', [idem]);
      if (prior.rows[0]) return { status: 'accepted', replay: true };
    }
    const f = await client.query('SELECT id FROM facilities WHERE id = $1 AND active', [data.facilityId]);
    if (!f.rows[0]) throw new AppError(400, 'INVALID_FACILITY', 'Unknown facility.');
    await client.query(
      `INSERT INTO patient_feedback (facility_id, courtesy_rating, clarity_rating, departments, comment, language, via_offline_sync, submitted_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7, COALESCE($8::timestamptz, now()))`,
      [data.facilityId, data.courtesyRating, data.clarityRating, data.department, data.comment, data.language, viaOfflineSync, submittedAt || null]
    );
    if (idem) await client.query('INSERT INTO sync_idempotency (key_hash, outcome) VALUES ($1, $2)', [idem, 'accepted']);
    return { status: 'accepted' };
  });
}

module.exports = { savePatientFeedback, spamCheck };
