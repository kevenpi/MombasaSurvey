'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');
const { AppError } = require('../services/errors');

function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, subCounty: user.sub_county || null, facilityId: user.facility_id || null, name: user.full_name },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

function authenticate(req, _res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new AppError(401, 'UNAUTHENTICATED', 'Please sign in.'));
  try {
    const p = jwt.verify(token, config.jwtSecret);
    req.user = { id: p.sub, role: p.role, subCounty: p.subCounty, facilityId: p.facilityId, name: p.name };
    return next();
  } catch {
    return next(new AppError(401, 'UNAUTHENTICATED', 'Session expired. Please sign in again.'));
  }
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new AppError(403, 'FORBIDDEN', 'You do not have permission for this action.'));
  }
  return next();
};

module.exports = { signToken, authenticate, requireRole };
