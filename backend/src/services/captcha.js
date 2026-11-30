'use strict';
/**
 * Literacy-friendly CAPTCHA: "Tap the 🐟". Stateless signed challenge (HMAC) + single-use nonce.
 * No third-party script, works on low-end phones, and reveals no data to outside services.
 */
const crypto = require('crypto');
const config = require('../config');
const { query } = require('../db/pool');

const ICONS = [
  { key: 'fish', emoji: '🐟', en: 'fish', sw: 'samaki' },
  { key: 'sun', emoji: '☀️', en: 'sun', sw: 'jua' },
  { key: 'tree', emoji: '🌴', en: 'palm tree', sw: 'mnazi' },
  { key: 'car', emoji: '🚗', en: 'car', sw: 'gari' },
  { key: 'house', emoji: '🏠', en: 'house', sw: 'nyumba' },
  { key: 'ball', emoji: '⚽', en: 'ball', sw: 'mpira' },
];
const TTL_MS = 30 * 60 * 1000;

const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (payload, secret) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createChallenge({ secret = config.captchaSecret, now = Date.now() } = {}) {
  const options = shuffle(ICONS).slice(0, 4);
  const target = options[crypto.randomInt(options.length)];
  const nonce = crypto.randomBytes(16).toString('hex');
  // The answer is never in the token in clear text: only an HMAC of nonce + answer.
  const payload = b64(JSON.stringify({ h: sign(`${nonce}:${target.key}`, secret), n: nonce, e: now + TTL_MS }));
  return {
    token: `${payload}.${sign(payload, secret)}`,
    target: { emoji: target.emoji, en: target.en, sw: target.sw },
    options: options.map((o) => ({ key: o.key, emoji: o.emoji })),
  };
}

/** Pure check (signature, expiry, answer). Returns nonce on success, null otherwise. */
function checkChallenge(token, answer, { secret = config.captchaSecret, now = Date.now() } = {}) {
  if (!token || !answer || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload, secret);
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!data || typeof data.n !== 'string' || data.e < now) return null;
  const expectedAnswer = sign(`${data.n}:${String(answer)}`, secret);
  if (expectedAnswer !== data.h) return null;
  return data.n;
}

/** Full verification including single-use nonce in the database. */
async function verifyChallenge(token, answer) {
  const nonce = checkChallenge(token, answer);
  if (!nonce) return false;
  const { rowCount } = await query(
    'INSERT INTO captcha_nonces (nonce) VALUES ($1) ON CONFLICT DO NOTHING', [nonce]
  );
  return rowCount === 1;
}

async function purgeOldNonces() {
  await query("DELETE FROM captcha_nonces WHERE used_at < now() - interval '1 day'");
}

module.exports = { createChallenge, checkChallenge, verifyChallenge, purgeOldNonces, ICONS };
