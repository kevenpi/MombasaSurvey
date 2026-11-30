'use strict';
const { z } = require('zod');
const defs = require('./definitions');

const { survey, keys } = defs;
const L = survey.limits;
const oneOf = (list) => z.enum(keys(list));
const multi = (list, max) =>
  z.array(oneOf(list)).min(1).max(max).refine((a) => new Set(a).size === a.length, 'Duplicate options');
const likertMap = (items) =>
  z.object(Object.fromEntries(items.map((i) => [i.key, z.number().int().min(1).max(5)]))).strict();
const freqMap = (items) =>
  z.object(Object.fromEntries(items.map((i) => [i.key, z.number().int().min(0).max(3)]))).strict();
const optText = (max) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

// Identifier: payroll number OR national ID. Never persisted with answers.
const identifierSchema = z.string().trim().min(4).max(20).regex(/^[A-Za-z0-9/-]+$/, 'Invalid identifier');

const staffAnswersSchema = z.object({
  facilityId: z.number().int().positive(),
  facilityLevel: oneOf(survey.facilityLevels),
  cadre: oneOf(survey.cadres),
  tenure: oneOf(survey.tenure),
  bottlenecks: multi(survey.bottlenecks, L.bottlenecksMax),
  bottleneckOther: optText(L.openTextMax),
  delayOther: optText(L.openTextMax),
  delayPoints: multi(survey.delayPoints, L.delayPointsMax),
  customerService: likertMap(survey.customerServiceItems),
  teamwork: likertMap(survey.teamworkItems),
  serviceComment: optText(L.openTextMax),
  safetyFrequency: freqMap(survey.safetyFrequencyItems),
  safetyCulture: likertMap(survey.safetyCultureItems),
  reportsMade: oneOf(survey.reportsMade),
  safetyComment: optText(L.openTextMax),
  motivators: multi(survey.motivators, L.motivatorsMax),
  teamSplit: oneOf(survey.teamSplit),
  tierFairness: oneOf(survey.tierFairness),
  metrics: multi(survey.metrics, L.metricsMax),
  distrust: multi(survey.distrust, L.distrustMax),
  nomination: z.object({
    name: z.string().trim().min(2).max(100),
    role: oneOf(survey.nomineeRoles),
    reason: z.string().trim().min(5).max(L.openTextMax),
  }).optional().nullable(),
  finalAdvice: optText(L.openTextMax),
  language: z.enum(['en', 'sw']).default('en'),
}).strict();

const staffSubmissionSchema = z.object({
  identifier: identifierSchema,
  answers: staffAnswersSchema,
  clientSubmissionId: z.string().uuid().optional(),
}).strict();

const patientSchema = z.object({
  facilityId: z.number().int().positive(),
  courtesyRating: z.number().int().min(1).max(5),
  clarityRating: z.number().int().min(1).max(5),
  // Older kiosks and queued offline responses send a single department.
  department: z.preprocess(
    value => typeof value === 'string' ? [value] : value,
    multi(survey.departments, survey.departments.length)
  ),
  comment: optText(L.patientCommentMax),
  language: z.enum(['en', 'sw']).default('en'),
  captchaToken: z.string().optional(),
  captchaAnswer: z.string().optional(),
  website: z.string().optional(), // honeypot: must be empty
  startedAt: z.number().optional(),
  clientSubmissionId: z.string().uuid().optional(),
}).strict();

const boolMap = (keyList) =>
  z.object(Object.fromEntries(keyList.map((k) => [k, z.boolean()]))).strict();

const spotCheckSchema = z.object({
  facilityId: z.number().int().positive(),
  visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ipc: boolMap(defs.ipcKeys),
  equipment: boolMap(defs.equipmentKeys),
  notes: optText(500),
}).strict();

const fairnessFlagSchema = z.object({
  facilityId: z.number().int().positive(),
  itemKey: z.enum(defs.equipmentKeys),
  category: z.enum(['stockout', 'broken_equipment']),
  description: z.string().trim().min(5).max(300),
  hqReference: optText(60),
}).strict();

function parse(schema, data) {
  const r = schema.safeParse(data);
  if (r.success) return { ok: true, data: r.data };
  return {
    ok: false,
    errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  };
}

module.exports = {
  identifierSchema, staffAnswersSchema, staffSubmissionSchema, patientSchema,
  spotCheckSchema, fairnessFlagSchema, parse,
};
