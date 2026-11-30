'use strict';
/**
 * Africa's Talking delivery reports: configure the callback URL in the AT dashboard as
 *   https://<your-domain>/api/sms/delivery-report?token=<SMS_CALLBACK_TOKEN>
 * AT posts form-encoded fields: id, status, phoneNumber, networkCode, failureReason, retryCount.
 */
const express = require('express');
const crypto = require('crypto');
const ah = require('../middleware/asyncHandler');
const config = require('../config');
const { query } = require('../db/pool');

const router = express.Router();

function tokenOk(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(config.sms.callbackToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post('/delivery-report', express.urlencoded({ extended: false }), ah(async (req, res) => {
  if (!tokenOk(req.query.token)) return res.status(403).send('forbidden');
  const id = req.body.id || req.body.MessageSid;
  const status = req.body.status || req.body.MessageStatus;
  if (id && status) {
    await query('UPDATE sms_messages SET status = $2, updated_at = now() WHERE provider_message_id = $1', [String(id), String(status).slice(0, 30)]);
  }
  return res.status(200).send('ok');
}));

module.exports = router;
