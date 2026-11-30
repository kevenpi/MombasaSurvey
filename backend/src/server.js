'use strict';
const config = require('./config');
const { createApp } = require('./app');
const { migrate } = require('./db/migrate');
const { purgeOldNonces } = require('./services/captcha');
const { pool } = require('./db/pool');

async function main() {
  if (process.env.AUTO_MIGRATE !== 'false') await migrate({ log: () => {} });
  const app = createApp();
  const server = app.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`CHSIRS API listening on http://localhost:${config.port} (${config.env}, SMS: ${config.sms.provider})`);
  });
  const timer = setInterval(() => purgeOldNonces().catch(() => {}), 6 * 60 * 60 * 1000);
  const shutdown = () => {
    clearInterval(timer);
    server.close(() => pool.end().then(() => process.exit(0)));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(`Failed to start: ${err.message}`);
  process.exit(1);
});
