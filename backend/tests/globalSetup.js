'use strict';
// Creates the chsirs_test database on first run so `npm test` works out of the box.
const { Client } = require('pg');

module.exports = async () => {
  const url = new URL(require('./testDbUrl')());
  const dbName = url.pathname.slice(1);
  const admin = new URL(url.href);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.href });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(`Cannot reach PostgreSQL for tests at ${url.host}: ${err.message}. Is the database running?`);
  }
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!rowCount) await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
  await client.end();
};
