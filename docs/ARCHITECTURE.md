# CHSIRS – System Architecture, Database & RBAC

County Health Service Improvement & Rewards System – Mombasa County Department of Health.

## 1. Architecture at a glance

```
 Staff phones / clinic kiosks / SCHMT tablets            County Admin laptops
 ┌──────────────────────────────────────────┐            ┌─────────────────────┐
 │ React PWA (Vite + Tailwind)               │            │ Same PWA, /admin     │
 │  • Service worker (Workbox) caches shell  │            │  dashboards, CSV,    │
 │  • IndexedDB outbox  ──► auto-sync        │            │  certificates, QR    │
 └──────────────┬───────────────────────────┘            └──────────┬──────────┘
                │ HTTPS (Caddy, Let's Encrypt)                       │
                ▼                                                    ▼
        ┌──────────────────────── Nginx (web container) ───────────────────────┐
        │ static PWA files            /api/* ─► Node.js Express API (port 4000) │
        └──────────────────────────────────────────┬───────────────────────────┘
                                                   │
          ┌────────────────────────────────────────┼─────────────────────────┐
          ▼                                        ▼                         ▼
   PostgreSQL 16                         SMS adapter                 Nightly pg_dump
   (survey, scores, audit)        console | Africa's Talking | Twilio   (backup container)
```

| Layer | Technology | Why |
|---|---|---|
| Frontend | React 18, Vite 6, Tailwind 3, vite-plugin-pwa (Workbox), `idb` | Small bundle for budget Android phones; installable; offline outbox |
| Backend | Node.js 22, Express 4, `zod` validation, `pg` | One language across the stack; easy for county ICT to maintain |
| Database | PostgreSQL 16 | Transactions + row locks make duplicate blocking race-free |
| SMS | Pluggable adapter (Africa's Talking / Twilio / console) | Switch provider by env var only |
| Hosting | Docker Compose + Caddy | One small VPS, automatic HTTPS, no Kubernetes needed |

Shared, bilingual question definitions live in `shared/survey-definitions.json` and `shared/spotcheck-checklist.json`. The backend validates against exactly the same option keys the frontend renders, so the two cannot drift apart.

## 2. Database schema

Migration: `backend/migrations/001_initial_schema.sql` (applied by `npm run db:migrate`; tracked in `schema_migrations`).

### Identifiable tables (access-controlled)

| Table | Purpose | Key columns |
|---|---|---|
| `facilities` | 49 facilities | `kephl_level` 2–5, generated `peer_tier` (1 = L2, 2 = L3, 3 = L4/L5), `sub_county` |
| `users` | Admins, SCHMT inspectors, facility in-charges | `role` enum, `sub_county` / `facility_id` scope, bcrypt hash, lockout counters |
| `eligible_staff` | Pre-uploaded payroll whitelist | `payroll_no` (unique), `national_id`, `phone`, `facility_id`, `has_submitted` — deliberately **no** submission timestamp |
| `survey_cycles` | One per quarter | `quarter` `YYYY-Qn`, single active cycle enforced by partial unique index |
| `cycle_turnout` | Aggregate counters per cycle × home facility | `eligible_count`, `submitted_count` |

### Anonymous tables (no link to a person)

| Table | Purpose | Notes |
|---|---|---|
| `submission_receipts` | Duplicate guard | PK (`cycle_id`, `identity_hash`); hash = HMAC-SHA256(pepper, `cycleId:P/No`) |
| `survey_responses` | The 20 answers | Random UUID id, `submitted_on` is a **date only**, no FK to staff, no IP |
| `peer_nominations` | Optional nominations | Stored separately from the response; `category` = clinical / customer_support |
| `sync_idempotency` | Offline retry dedupe | Hash of the client UUID only |
| `patient_feedback` | Exit micro-survey | `via_offline_sync` flag for kiosk submissions without CAPTCHA |

### Operations tables

`spot_checks` (35-point checklist results as JSONB + pass counts), `fairness_flags` (status `reported → verified/rejected → resolved`), `quarterly_scores` (immutable-per-run snapshot of every component, eligibility reasons, lockout and award), `sms_messages`, `audit_log`, `captcha_nonces`.

Indexes: tier/sub-county on facilities; partial index for non-responders; `(cycle_id, facility_id)` on responses; `(facility_id, submitted_at)` on patient feedback; `(facility_id, visit_date)` on spot-checks; `(quarter, peer_tier, total_score)` on scores.

## 3. Anonymisation flow (Module A)

```
POST /api/staff/surveys { identifier, answers }        ← identifier exists only in request memory
  BEGIN
   1. SELECT … FROM eligible_staff WHERE payroll_no = ? OR national_id = ? FOR UPDATE
   2. reject: not found / inactive (404), has_submitted (409), no active cycle (423)
   3. INSERT submission_receipts (cycle_id, HMAC(pepper, cycleId:P/No))   ← PK blocks races & tampering
   4. UPDATE eligible_staff SET has_submitted = TRUE
   5. UPDATE cycle_turnout SET submitted_count += 1  (home facility)
   ── nothing identifying is used after this line ──
   6. INSERT survey_responses (explicit column allow-list; random UUID; date-only)
   7. INSERT peer_nominations (separate row, no response id)
  COMMIT
  → 201 { status: "accepted" }   (no response id is returned)
```

Defences that the test suite checks:

* `answers` uses a **strict** schema — any extra field such as `payrollNo` rejects the whole submission.
* The receipt hash is keyed with `IDENTITY_PEPPER`, which lives only in the API environment, never in the database. Someone with a database dump alone cannot test P/Nos against it. (Anyone holding both the dump **and** the pepper could brute-force ~2,500 P/Nos, so store the pepper like a password and keep it away from DB administrators.)
* No IP address or user agent is stored anywhere: the API access log records method, path, status and time only; Nginx uses an IP-free log format; Caddy access logging is off.
* `has_submitted` has no timestamp, and responses store only a date, so the two cannot be joined by time.
* Concurrent double-submits: the row lock plus the receipt primary key guarantee exactly one response.
* Offline: the P/No sits in the device's IndexedDB outbox only until the server confirms; it is deleted in the same transaction that removes the queued item.

## 4. Role-based access control

| Capability | County Admin | SCHMT Inspector | Facility In-charge | Staff (P/No) | Patient (public) |
|---|:-:|:-:|:-:|:-:|:-:|
| Submit staff survey | – | – | – | ✓ own, once per cycle | – |
| Submit patient feedback | – | – | – | – | ✓ (CAPTCHA + rate limit) |
| Record spot-check | ✓ all | ✓ own sub-county | – | – | – |
| Report supply-chain flag | ✓ all | ✓ own sub-county | ✓ own facility | – | – |
| Verify / reject / resolve flag | ✓ (incl. own) | ✓ own sub-county, **not their own report** | – | – | – |
| Dashboard, turnout, leaderboard, insights, nominations | ✓ all | ✓ own sub-county | – | – | – |
| Export non-responders CSV | ✓ (audited) | – | – | – | – |
| Send SMS invites/reminders | ✓ (audited) | – | – | – | – |
| Recalculate scores, open cycles, import staff list | ✓ | – | – | – | – |

Enforced server-side in `backend/src/middleware/auth.js` (role) and `backend/src/services/scope.js` (data scope). JWTs expire after 8 hours; 5 failed logins lock the account for 15 minutes.

## 5. Scoring engine (Module D)

Pure functions in `backend/src/services/scoring.js`; database aggregation in `scoreRepository.js`.

| Section | Component | Max | Formula |
|---|---|---:|---|
| Customer Service & Patient Experience (35) | Patient courtesy rating | 20 | (avg − 1) / 4 × 20 |
| | Complaint & wait-time | 15 | 7.5 × (avg clarity − 1)/4 + 7.5 × (1 − complaint rate); complaint = any rating ≤ 2 |
| Patient Safety & Hygiene (35) | SCHMT IPC checklist | 15 | mean(passed / 20) × 15 |
| | Equipment & triage | 10 | mean(passed / (15 − excused failures)) × 10 |
| | Staff safety-reporting volume | 10 | min(1, mean reports per respondent / 2) × 10 |
| Staff Teamwork & Turnout (20) | Teamwork Likert | 10 | (avg − 1) / 4 × 10 |
| | Survey turnout | 10 | submitted / eligible × 10 |
| Most Improved bonus | | 10 | base ≥ 1.10 × previous quarter's base |

* **Supply-Chain Fairness:** a failed equipment item is excused when a flag for the same item was reported on or before the visit, has been **verified**, and was not resolved before the visit.
* **Eligibility:** turnout ≥ 60 % and ≥ 30 patient responses in every completed month of the quarter. Ineligible facilities still get a score for coaching but no award.
* **Awards per peer tier:** Top Scoring (“Frontline Champion”) = highest eligible total not under No-Repeat Lockout (won Top Scoring last quarter). Most Improved = largest eligible % gain among bonus earners, excluding the Top Scorer.

## 6. Privacy guardrails (Module E)

* Facilities with fewer than `PRIVACY_MIN_RESPONSES` (default 5) responses: cadre breakdown, averages and free-text comments hidden.
* Facilities at or above the threshold: any individual cadre cell under 5 is shown only as “<5”, without its average.
* County-wide cadre totals: the same small-cell suppression.
* Comments are always shown without cadre or tenure, in random order.

## 7. API reference

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | – | Liveness |
| `GET /api/facilities`, `GET /api/cycle` | – | Reference data (cached offline) |
| `POST /api/staff/verify` | – | P/No / National ID pre-check |
| `POST /api/staff/surveys` | – | Anonymised submission |
| `GET /api/patient/challenge`, `POST /api/patient/feedback` | – | Exit survey with picture CAPTCHA |
| `POST /api/sync` | – | Batch upload of the offline outbox (≤ 50 items, per-item outcome) |
| `POST /api/auth/login`, `GET /api/auth/me` | – / JWT | Sign in |
| `GET/POST /api/spot-checks` | Admin, SCHMT | Spot-checks |
| `GET/POST /api/fairness-flags`, `PATCH /:id/verify`, `PATCH /:id/resolve` | Scoped | Supply-chain flags |
| `GET /api/admin/summary · turnout · analytics/cadre · analytics/bottlenecks · analytics/comments · scores · nominations · certificate/:id · cycles` | Admin, SCHMT | Dashboard data |
| `GET /api/admin/non-responders.csv`, `POST /api/admin/sms/invites · sms/reminders · scores/compute · cycles · staff/import` | Admin | Operations |
| `POST /api/sms/delivery-report?token=…` | Shared token | Africa's Talking delivery reports |

### Staff whitelist import

`POST /api/admin/staff/import` (Content-Type `text/csv`) with header `payroll_no,national_id,full_name,phone,facility_code,cadre`. Add `?mode=replace` to deactivate anyone missing from the file. Cadre must be one of the keys in `shared/survey-definitions.json` (`doctor`, `clinical_officer`, `nurse`, `lab_pharm_rad`, `records_admin`, `support_cleaner`, `support_security`, `support_driver`, `support_cook`, `support_casual`).
