'use strict';
// Vercel serverless entry: the same Express app the Docker API runs, without listen().
// Migrations are NOT run here; apply them from a workstation with `npm run db:migrate`.
const { createApp } = require('../backend/src/app');

module.exports = createApp();
