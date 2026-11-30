'use strict';
// Loads the shared bilingual definitions (single source of truth with the frontend).
const path = require('path');
const fs = require('fs');

function loadShared(file) {
  // Works both in the repo (../shared) and inside the Docker image (/app/shared).
  const candidates = [
    path.join(__dirname, '..', '..', '..', 'shared', file),
    path.join(__dirname, '..', '..', 'shared', file),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error(`Shared definition file ${file} not found`);
  return JSON.parse(fs.readFileSync(found, 'utf8'));
}

const survey = loadShared('survey-definitions.json');
const checklist = loadShared('spotcheck-checklist.json');
const keys = (list) => list.map((o) => o.key);

module.exports = {
  survey,
  checklist,
  keys,
  cadreKeys: keys(survey.cadres),
  ipcKeys: keys(checklist.ipc),
  equipmentKeys: keys(checklist.equipment),
  nomineeRoleGroup: Object.fromEntries(survey.nomineeRoles.map((r) => [r.key, r.group])),
  reportsValue: Object.fromEntries(survey.reportsMade.map((r) => [r.key, r.value])),
};
