'use strict';
/**
 * Pluggable SMS adapter. SMS_PROVIDER = console | africastalking | twilio
 * Every message is logged in sms_messages; delivery reports update the status via webhook.
 */
const config = require('../config');
const { query } = require('../db/pool');

function normaliseKenyanPhone(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (/^\+254[17]\d{8}$/.test(digits)) return digits;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  return null;
}

const consoleProvider = {
  name: 'console',
  async send(recipients, message) {
    // eslint-disable-next-line no-console
    console.log(`[SMS:console] to ${recipients.length} recipient(s): ${message}`);
    return recipients.map((to) => ({ to, status: 'Logged', messageId: `console-${Date.now()}-${to.slice(-4)}`, cost: '0' }));
  },
};

const africasTalkingProvider = {
  name: 'africastalking',
  async send(recipients, message, cfg = config.sms) {
    const host = cfg.atSandbox ? 'https://api.sandbox.africastalking.com' : 'https://api.africastalking.com';
    const body = new URLSearchParams({ username: cfg.atUsername, to: recipients.join(','), message });
    if (cfg.atSenderId) body.set('from', cfg.atSenderId);
    const res = await fetch(`${host}/version1/messaging`, {
      method: 'POST',
      headers: { apiKey: cfg.atApiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) throw new Error(`Africa's Talking error ${res.status}: ${await res.text()}`);
    const json = await res.json();
    const list = (json.SMSMessageData && json.SMSMessageData.Recipients) || [];
    return recipients.map((to) => {
      const r = list.find((x) => x.number === to) || {};
      return { to, status: r.status || 'Unknown', messageId: r.messageId || null, cost: r.cost || null };
    });
  },
};

const twilioProvider = {
  name: 'twilio',
  async send(recipients, message, cfg = config.sms) {
    const auth = Buffer.from(`${cfg.twilioSid}:${cfg.twilioToken}`).toString('base64');
    const out = [];
    for (const to of recipients) {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.twilioSid}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: to, From: cfg.twilioFrom, Body: message }),
      });
      const json = await res.json().catch(() => ({}));
      out.push({ to, status: res.ok ? (json.status || 'queued') : `Failed (${res.status})`, messageId: json.sid || null, cost: null });
    }
    return out;
  },
};

const providers = { console: consoleProvider, africastalking: africasTalkingProvider, twilio: twilioProvider };

function getProvider(name = config.sms.provider) {
  const p = providers[name];
  if (!p) throw new Error(`Unknown SMS provider "${name}"`);
  return p;
}

/** Sends in batches of 100 (AT bulk limit friendly) and logs each recipient. */
async function sendBulk(phones, message, purpose = 'other', provider = getProvider()) {
  const valid = [...new Set(phones.map(normaliseKenyanPhone).filter(Boolean))];
  const invalid = phones.length - valid.length;
  const results = [];
  for (let i = 0; i < valid.length; i += 100) {
    const batch = valid.slice(i, i + 100);
    let sent;
    try {
      sent = await provider.send(batch, message);
    } catch (err) {
      sent = batch.map((to) => ({ to, status: `Error: ${err.message}`.slice(0, 30), messageId: null, cost: null }));
    }
    for (const r of sent) {
      await query(
        `INSERT INTO sms_messages (recipient, message, purpose, provider, status, provider_message_id, cost)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [r.to, message, purpose, provider.name, String(r.status).slice(0, 30), r.messageId, r.cost]
      );
      results.push(r);
    }
  }
  return { attempted: valid.length, invalidNumbers: invalid, results };
}

module.exports = { sendBulk, getProvider, normaliseKenyanPhone, providers };
