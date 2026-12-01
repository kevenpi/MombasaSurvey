'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const config = require('./config');
const { errorHandler } = require('./middleware/errors');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    credentials: false,
  }));
  app.use(express.json({ limit: '256kb' }));

  // Privacy-safe access log: method, path (no query string), status, time. No IP, no user agent, no body.
  if (config.env !== 'test') {
    app.use(morgan((tokens, req, res) => [
      new Date().toISOString(), tokens.method(req, res), req.originalUrl.split('?')[0], tokens.status(req, res), `${tokens['response-time'](req, res)}ms`,
    ].join(' ')));
  }

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', require('./routes/public'));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/staff', require('./routes/staff'));
  app.use('/api/patient', require('./routes/patient'));
  app.use('/api/sync', require('./routes/sync'));
  app.use('/api/spot-checks', require('./routes/spotChecks'));
  app.use('/api/fairness-flags', require('./routes/fairness'));
  app.use('/api/admin', require('./routes/admin'));
  app.use('/api/sms', require('./routes/smsWebhook'));

  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown endpoint.' } }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
