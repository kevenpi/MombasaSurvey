# CHSIRS – Vercel deploy handoff (30 Nov 2026)

Project root: `/Users/kevenpi/Mombasa Survey/chsirs`
Goal: deploy CHSIRS to Vercel production, backed by the Supabase project `chsirs-prod`.

## Status

| Piece | State |
|---|---|
| Supabase `chsirs-prod` (id `oiztuwwcfymhhrxamiyk`, org Sugen, region eu-west-2, $0/mo) | Checked 1 Dec 2026: migration 001 only, 49 sample facilities, zero eligible staff and no open cycle. Admin `admin.health` created |
| Supabase public REST API | Locked: RLS on all 17 tables, 0 grants to `anon`/`authenticated` |
| App DB role | `chsirs_app` (owns the tables). Password in `.env.vercel` → `DB_APP_PASSWORD` |
| Vercel config | `vercel.json` + `api/index.js` written (no app code changed) |
| Vercel project | **Not created.** Last attempt failed: `Your Team exceeded our fair use limits and has been blocked` (account `kevenpi`, team `kevenpi0501-4596`, Hobby plan) |
| Local prod stack | Running at `https://localhost` (Docker/Colima, Caddy, nightly backups). Independent of Vercel |

## Secrets

All values are in `.env.vercel` (git-ignored, chmod 600). Do not paste them into chat or commit them.
The values in `.env.vercel` are already used by Supabase. Don't regenerate them; in particular, `IDENTITY_PEPPER` must not change during a survey cycle.

## Before accepting responses

The application requires migrations 001–004. Before changing the hosted database, take a restorable backup. Run the ordinary migrator as `chsirs_app` through the session pooler and verify the four filenames in `schema_migrations`. The reset and seed commands are for disposable databases.

Use the approved facility list, import the authorized staff roster, and open the intended survey cycle. Confirm London hosting approval and the production backup arrangement with the owner. Local walkthrough credentials belong to the local database.

## Steps

1. Confirm the Vercel account is unblocked (`vercel whoami`, then `vercel link` must not return the fair-use error).
   Note: Hobby is non-commercial only; a county system likely needs Pro.
2. Link the project from the project root:
   ```bash
   cd "/Users/kevenpi/Mombasa Survey/chsirs"
   npx vercel@latest link --yes --project chsirs
   ```
3. Add production env vars. Build `DATABASE_URL` from the password; use the **transaction pooler (port 6543)** for serverless:
   ```bash
   set -a; source .env.vercel; set +a
   DATABASE_URL="postgresql://chsirs_app.oiztuwwcfymhhrxamiyk:${DB_APP_PASSWORD}@aws-1-eu-west-2.pooler.supabase.com:6543/postgres?uselibpqcompat=true&sslmode=require"
   for k in NODE_ENV JWT_SECRET IDENTITY_PEPPER CAPTCHA_SECRET SMS_CALLBACK_TOKEN SMS_PROVIDER TRUST_PROXY PG_POOL_MAX AUTO_MIGRATE; do
     printf '%s' "${!k}" | npx vercel@latest env add "$k" production
   done
   printf '%s' "$DATABASE_URL" | npx vercel@latest env add DATABASE_URL production
   ```
   (zsh: replace `${!k}` with `${(P)k}`.)
   Host note: `aws-0-eu-west-2` does NOT work for this project; `aws-1-eu-west-2` does.
4. Deploy: `npx vercel@latest deploy --prod --yes`. Note the production URL (e.g. `https://chsirs.vercel.app`).
5. Set the URL vars, then redeploy:
   ```bash
   printf '%s' "https://<prod-domain>" | npx vercel@latest env add CORS_ORIGINS production
   printf '%s' "https://<prod-domain>" | npx vercel@latest env add PUBLIC_APP_URL production
   npx vercel@latest deploy --prod --yes
   ```
6. Smoke test:
   * `curl https://<prod-domain>/api/health` → `{"status":"ok",...}`
   * `curl -I https://<prod-domain>/` → 200 with CSP / X-Frame-Options headers
   * Log in at `https://<prod-domain>` as `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env.vercel`
   * Open a deep link (e.g. `/admin`) directly → the SPA loads, no 404
   * If the API returns 500 with "shared" file errors, the `includeFiles: "shared/**"` in `vercel.json` didn't take; check function logs

## Gotchas

* The Vercel CLI can hang after printing its output. Run it with a time limit or in the background.
* Migrations do NOT run on Vercel (`AUTO_MIGRATE=false`). Run future migrations from a workstation against the session pooler (port 5432), e.g. with the built API image:
  `docker run --rm -e NODE_ENV=development -e DATABASE_URL="<url with :5432>" chsirs-api node src/db/migrate.js`
  After any migration that adds tables, re-run the RLS/revoke lockdown (enable RLS, `REVOKE ALL ... FROM anon, authenticated, PUBLIC`) **as `chsirs_app`**; the `postgres` role isn't the table owner, so it can't do this.
* Docker on this Mac: Colima, no buildx. Build with `DOCKER_BUILDKIT=0 docker build ...`.

## Known gaps on Vercel (accepted by owner)

* Data is hosted in London, not Kenya (DPA reg. 26). Get DPO sign-off before real staff data goes in.
* Rate limits are in memory, so they apply per function instance only.
* The CAPTCHA nonce purge timer (`server.js`) doesn't run on serverless. Add a Vercel cron or run it periodically.
* Supabase free tier has no downloadable backups. Add `pg_dump` from a workstation, or upgrade.
* The facility list is the SAMPLE list from `backend/src/data/facilities.js` (codes MSA-001…049). Replace it with the KMHFL extract before printing QR posters.
* There's no password-change UI. Change the admin password with SQL, as in `docs/DEPLOYMENT.md`.
