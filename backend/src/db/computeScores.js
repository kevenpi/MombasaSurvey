'use strict';
// Usage: npm run scores:compute -- 2026-Q4   (defaults to the current quarter)
const { pool } = require('./pool');
const { computeAndStoreQuarter } = require('../services/scoreRepository');
const { quarterOf } = require('../services/scoring');

const quarter = process.argv[2] || quarterOf(new Date());
computeAndStoreQuarter(quarter)
  .then((results) => {
    console.log(`Computed ${results.length} facility scores for ${quarter}.`);
    for (const r of results.filter((x) => x.award)) {
      console.log(`  Tier ${r.peerTier} ${r.award.padEnd(13)} ${r.facilityName} (${r.total})`);
    }
    return pool.end();
  })
  .catch((err) => { console.error(err.message); process.exit(1); });
