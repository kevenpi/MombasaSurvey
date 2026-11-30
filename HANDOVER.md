# CHSIRS – Developer Handover

Mombasa County Department of Health · 30 November 2026

This note gets a new developer productive quickly. Read `README.md` first, then this file.

## 1. What the system is

A mobile-first, bilingual (English/Kiswahili), offline-capable PWA for Mombasa County's 49 health facilities:

* **Anonymous staff survey** (P/No or National ID → whitelist check → identity stripped before the answers are stored).
* **Patient exit micro-survey** opened from facility QR posters.
* **SCHMT spot-checks** (35-point checklist) with **Supply-Chain Fairness flags**.
* **100-point quarterly scorecard** per peer tier, with awards, and a **County Admin dashboard**.

## 2. Stack and layout

| Part | Tech | Where |
|---|---|---|
| API | Node.js 22+, Express 4, `pg`, `zod`, JWT, bcrypt | `backend/` |
| Database | PostgreSQL 16, plain SQL migrations | `backend/migrations/` |
| Web app | React 18, Vite 6, Tailwind 3, vite-plugin-pwa (Workbox), IndexedDB (`idb`) | `frontend/` |
| Shared definitions | Bilingual survey options + spot-check checklist (used by both sides) | `shared/` |
| Deployment | Docker Compose, Nginx (web), Caddy (HTTPS), nightly `pg_dump` | `docker-compose*.yml`, `deploy/` |
| Docs | Architecture, deployment, setup guides, UAT script | `docs/` |

Key files:

* `backend/src/services/anonymizer.js` – verification + anonymised submission (the privacy core; read this first).
* `backend/src/services/scoring.js` – pure 100-point scoring functions; `scoreRepository.js` gathers the data.
* `backend/src/services/privacy.js` – small-facility (< 5) and small-cell masking.
* `frontend/src/offline/queue.js` + `SyncProvider.jsx` – offline outbox and auto-sync.
* `backend/src/db/seed.js` – demo data (49 facilities, 2,535 staff, two quarters).

## 3. Run it locally

Requires Node.js 22+ and Docker Desktop.

```bash
npm install
cp backend/.env.example backend/.env      # Windows: copy backend\.env.example backend\.env
docker compose up -d db                   # PostgreSQL on 5432 (set DB_PORT=5433 in a root .env if 5432 is taken)
npm run db:setup                          # migrations + demo data
npm run dev                               # API :4000 + web :5173
npm test                                  # 74 backend (Jest) + 8 frontend (Vitest) tests
```

Demo logins: `admin / Admin@2026!`, `schmt.kisauni / Schmt@2026!`, `incharge.mwakirunge / Incharge@2026!`. Staff P/Nos: `100001`, `100002`, `100003`.

Full beginner walkthrough: `docs/LOCAL_SETUP_GUIDE.md` (or the Word version in `docs/`).

## 4. Secrets – never commit or share these

* `backend/.env`, the root `.env` and `.env.production` are git-ignored. Each developer creates their own from `backend/.env.example`.
* Production needs unique `JWT_SECRET`, `IDENTITY_PEPPER`, `CAPTCHA_SECRET`, `POSTGRES_PASSWORD`, `SMS_CALLBACK_TOKEN` (the API refuses to start in production without them).
* **`IDENTITY_PEPPER` must never change during a survey cycle**: changing it would let staff submit twice.

## 5. What has been verified and what has not

Verified by the original build:

* All 82 automated tests pass (Node 22 and Node 26.13.1).
* Full browser walkthrough in development mode: survey and duplicate blocking, offline queue and auto-sync, patient kiosk, spot-check and flags, dashboard, CSV export, privacy masking, roles.
* The Dockerfiles' build steps (`npm ci`, `vite build`) run cleanly, and the Nginx config was validated and served the app and API correctly (30 Nov 2026).

**Not yet verified end to end:**

* Building and running the Docker images (the authoring environment had no Docker Hub access). The first `docker compose up --build` on a real machine is the real test.
* The production stack with Caddy and automatic HTTPS (`docker-compose.prod.yml`).
* Live SMS through Africa's Talking (the adapter is unit-tested against the documented API shape; only the console provider has run).
* Opening the installed PWA with no connection in a real phone browser.

Fixed on 30 Nov 2026: `frontend/nginx.conf` had `log_format` inside the `server {}` block, which nginx rejects. The web container would have exited on start-up. It now sits at http level.

## 6. Known gaps and suggested next steps

1. **No screens for user management or password changes.** Users and passwords are currently managed with SQL or one-off `node -e` commands (see `docs/DEPLOYMENT.md`). Add a "change my password" page and admin user management.
2. **No upload screens for the staff whitelist or for opening survey cycles.** The APIs exist (`POST /api/admin/staff/import`, `POST /api/admin/cycles`); add admin pages for them.
3. **Facility list is sample data.** Replace `backend/src/data/facilities.js` with the official KMHFL extract and add an import path.
4. **Admin and SCHMT screens are English only.** Staff and patient screens are bilingual. Strings are in `frontend/src/lib/i18n.jsx`, and the Kiswahili needs a native-speaker review.
5. **Logos are SVG placeholders.** Drop the official PNGs into `frontend/public/assets/`.
6. **Rate limits are in memory.** Fine for one API instance; switch to a shared store if you scale out.
7. **Patient feedback sent from an offline kiosk skips the CAPTCHA.** These rows are flagged with `via_offline_sync`. Review their share, or add device registration for kiosks.
8. **Demo seed is relative to the current date**, so demo numbers (e.g. which facilities are eligible) change from day to day. Tests use their own fixtures and are unaffected.
9. **Hosting location.** Kenya's Data Protection (General) Regulations, 2021, reg. 26, may require health-care data to be processed in Kenya or to keep a copy there. Confirm with the county legal office / Data Protection Officer before choosing a host outside Kenya. For example, Contabo has no African data centre.
10. **Sessions** use an 8-hour JWT stored in `localStorage`, with no refresh tokens or server-side revocation. Consider httpOnly cookies and revocation for production.
11. **The end-to-end browser test used during the build is not in the repo.** Adding Playwright tests under `frontend/e2e/` would protect the main user journeys.

## 7. Where to find more

| Document | Contents |
|---|---|
| `docs/ARCHITECTURE.md` | Schema, anonymisation flow, RBAC matrix, scoring formulas, API reference |
| `docs/DEPLOYMENT.md` | Server hardening, Docker + HTTPS, backups, Africa's Talking, quarterly operations |
| `docs/LOCAL_SETUP_GUIDE.md` / `.docx` | Step-by-step Windows setup |
| `docs/CHSIRS_UAT_Test_Script.docx` | 69 acceptance tests with test data IDs |
| `docs/staff-import-template.csv` | Whitelist CSV format |
