'use strict';
// Test DB = same server/credentials as backend/.env DATABASE_URL, database name + "_test".
const path = require('path');
const dotenv = require('dotenv');

module.exports = function testDbUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const parsed = dotenv.config({ path: path.join(__dirname, '..', '.env'), processEnv: {} }).parsed || {};
  const base = new URL(parsed.DATABASE_URL || 'postgres://chsirs:chsirs_local_pw@localhost:5432/chsirs');
  base.pathname = `/${base.pathname.slice(1)}_test`;
  return base.href;
};
