# CHSIRS – County Health Service Improvement & Rewards System

Mombasa County Department of Health · Public Health & ICT Departments

A mobile-first, offline-capable web app (PWA) for:

* **Anonymous staff surveys** — staff sign in with a Payroll Number or National ID (no email needed). The number is checked against the payroll whitelist, used once to block duplicates, and stripped before the 20 answers are saved.
* **Patient exit micro-surveys** — 3 questions, 5 gold stars with faces, opened from a facility QR poster; works on shared kiosk tablets.
* **SCHMT spot-checks** — a 35-point IPC and equipment checklist, plus **Supply-Chain Fairness flags** so facilities are not penalised for County HQ supply or repair delays.
* **A 100-point quarterly scorecard** — three peer tiers, Most Improved bonus, 60 % turnout and 30-patients-a-month eligibility rules, No-Repeat Lockout.
* **County dashboard** — live turnout, non-responder CSV and SMS reminders, privacy-masked insights, peer nominations, printable certificates and QR posters.

Everything is bilingual (English / Kiswahili) and works offline at rural dispensaries: submissions queue on the phone and send themselves when the connection returns.

## Quick start (local)

Requires Node.js 22+, Docker Desktop.

```bash
npm install                                  # installs backend + frontend
cp backend/.env.example backend/.env         # Windows: copy backend\.env.example backend\.env
docker compose up -d db                      # PostgreSQL 16
npm run db:setup                             # tables + demo data (49 facilities, 2,535 staff)
npm run dev                                  # API :4000 + web app :5173
```

Open **http://localhost:5173**. Logins: `admin / Admin@2026!`, `schmt.kisauni / Schmt@2026!`. Staff P/Nos: `100001`, `100002`, `100003`.

Run all tests: `npm test` (82 automated tests).

## Documentation

| Document | Contents |
|---|---|
| [docs/LOCAL_SETUP_GUIDE.md](docs/LOCAL_SETUP_GUIDE.md) | Step-by-step Windows laptop setup, test credentials, browser walkthrough, troubleshooting (Word version in docs/) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture, PostgreSQL schema, anonymisation flow, RBAC matrix, scoring formulas, API reference |
| [HANDOVER.md](HANDOVER.md) | For developers taking over: what is verified, known gaps, next steps |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Hosting recommendation, server hardening, Docker deployment with HTTPS, backups, Africa's Talking SMS, quarterly operations |

## Project layout

```
backend/    Express API · migrations/ · src/services (anonymizer, scoring, privacy, sms, captcha) · tests/ (Jest)
frontend/   React PWA · src/offline (IndexedDB outbox + auto-sync) · src/pages · tests/ (Vitest)
shared/     Bilingual survey + checklist definitions used by both sides
deploy/     Caddyfile, backup.sh, restore.sh, .env.production.example
```

## Before go-live

* Replace the sample facility list (`backend/src/data/facilities.js`) with the official KMHFL extract and import the real payroll whitelist.
* Drop the official logos into `frontend/public/assets/` as `mombasa-county-logo.png` and `mombasa-ict-logo.png` (the SVG placeholders are used until then).
* Have the Kiswahili text reviewed (`frontend/src/lib/i18n.jsx`, `shared/*.json`).
* Register with the ODPC and complete a Data Protection Impact Assessment (see docs/DEPLOYMENT.md).
