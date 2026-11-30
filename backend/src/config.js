'use strict';
const path = require('path');
require('dotenv').config({ path: process.env.DOTENV_PATH || path.join(__dirname, '..', '.env') });

const env = process.env.NODE_ENV || 'development';

function required(name, devDefault) {
  const v = process.env[name];
  if (v && v.length) return v;
  if (env === 'production') throw new Error(`Missing required environment variable ${name}`);
  return devDefault;
}

const config = {
  env,
  port: Number(process.env.PORT || 4000),
  databaseUrl: required('DATABASE_URL', 'postgres://chsirs:chsirs_local_pw@localhost:5432/chsirs'),
  jwtSecret: required('JWT_SECRET', 'dev-only-jwt-secret-change-me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  // Server-only pepper for the one-way identity hash. Never store it in the database.
  identityPepper: required('IDENTITY_PEPPER', 'dev-only-identity-pepper-change-me'),
  captchaSecret: required('CAPTCHA_SECRET', 'dev-only-captcha-secret-change-me'),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:8080')
    .split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY || 'loopback',
  publicAppUrl: process.env.PUBLIC_APP_URL || 'http://localhost:5173',
  privacyMinResponses: Number(process.env.PRIVACY_MIN_RESPONSES || 5),
  sms: {
    provider: process.env.SMS_PROVIDER || 'console', // console | africastalking | twilio
    atUsername: process.env.AT_USERNAME || 'sandbox',
    atApiKey: process.env.AT_API_KEY || '',
    atSenderId: process.env.AT_SENDER_ID || '',
    atSandbox: (process.env.AT_USERNAME || 'sandbox') === 'sandbox',
    twilioSid: process.env.TWILIO_ACCOUNT_SID || '',
    twilioToken: process.env.TWILIO_AUTH_TOKEN || '',
    twilioFrom: process.env.TWILIO_FROM || '',
    callbackToken: process.env.SMS_CALLBACK_TOKEN || 'dev-callback-token',
  },
};

module.exports = config;
