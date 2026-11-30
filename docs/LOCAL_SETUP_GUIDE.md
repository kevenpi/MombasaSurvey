# CHSIRS – Local Setup & Testing Guide (Windows)

This guide gets the whole system running on a Windows 10/11 laptop in about 20 minutes, then walks you through testing every core feature in Chrome.

**How it runs on your laptop**

* **PostgreSQL** runs inside **Docker Desktop**, so you don't install a database yourself.
* The **API** (Node.js, port 4000) and the **web app** (Vite, port 5173) run directly in Windows, so code changes reload instantly.

All commands are for **PowerShell**. Open it with **Start → type "PowerShell" → Windows PowerShell**. You do not need "Run as administrator" unless a step says so.

---

## 1. Software prerequisites

### Compatibility check of laptop "asif" (18 Nov 2026)

| Tool | Needed | Found on your laptop | Status |
|---|---|---|---|
| Node.js + npm | Node 20 or newer | Node **v26.13.1**, npm **11.20.0** (`C:\Program Files\nodejs`) | ✅ Ready. The full test suite was run on this exact version and passes |
| Git | any recent | Git for Windows **2.56.1** | ✅ Ready |
| Docker Desktop | with Compose v2+ | Docker Desktop **4.99**, Engine 29.9.3, Compose v5.7.0 (per-user install) | ⚠️ Installed but **never started**: do step 1.2 |
| WSL 2 | required by Docker Desktop | WSL is installed | ✅ Ready (update in 1.2 if Docker asks) |
| Google Chrome | for offline/PWA testing | Installed | ✅ Ready |
| VS Code | optional editor | Installed | ✅ Optional |
| PostgreSQL | **not** needed | not installed | ✅ Good: Docker provides it, and port 5432 is free |
| Python | **not** needed | installed | – The project doesn't use it |

Things on your laptop that can get in the way, with fixes in this guide:

* **McAfee** real-time scanning can make `npm install` very slow or block a build tool. See 6.4.
* **PowerShell script policy** can stop `npm` from running. See 1.3.

If you set this up on a different Windows laptop, install the missing tools from:

* Node.js LTS: https://nodejs.org/en/download
* Git: https://git-scm.com/download/win
* Docker Desktop: https://www.docker.com/products/docker-desktop/
* Chrome: https://www.google.com/chrome/

### 1.1 Check virtualization is on (Docker needs it)

Press **Ctrl + Shift + Esc** → **Performance** → **CPU**. Under the graph, **Virtualization** must say **Enabled**.

If it says Disabled, turn on Intel VT-x / "Virtualization Technology" in the HP BIOS:

1. Restart and press **F10** at the HP logo.
2. Go to **Advanced** (or **System Configuration**), turn on **Virtualization Technology**, then save and exit.

### 1.2 Start Docker Desktop for the first time

1. **Start menu → Docker Desktop**.
2. Accept the service agreement. Choose **Use recommended settings** if asked, then **Finish**.
3. Skip the sign-in (it isn't needed) and any survey.
4. Wait until the bottom-left of the Docker window shows **Engine running** (green). The first start can take 1–3 minutes.

If Docker says **WSL needs updating** or **WSL 2 installation is incomplete**:

1. Open PowerShell **as administrator** (right-click → Run as administrator).
2. Run:
   ```powershell
   wsl --update
   ```
3. Restart Windows, then start Docker Desktop again.

To make Docker start by itself every time you log in, tick **Settings → General → Start Docker Desktop when you sign in**.

### 1.3 Allow PowerShell to run npm

Node installs `npm` as a PowerShell script, and Windows blocks scripts by default. Run this once (not as administrator):

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

Type **Y** if asked.

### 1.4 Verify everything

Close PowerShell, open a **new** PowerShell window, and run:

```powershell
node --version
npm --version
git --version
docker --version
docker compose version
docker run --rm hello-world
```

You should see output like this:

```
v26.13.1
11.20.0
git version 2.56.1.windows.1
Docker version 29.9.3, build …
Docker Compose version v5.7.0
Hello from Docker!  …
```

If `docker` is "not recognized", Docker Desktop isn't running yet, or PowerShell was opened before it finished installing. Start Docker, open a new PowerShell window and try again.

---

## 2. Project setup & configuration

### 2.1 Put the code in a short folder outside OneDrive

Use `C:\dev`. Short paths avoid Windows path-length problems in `node_modules`, and keeping the project out of OneDrive and Desktop avoids file-sync locks.

```powershell
New-Item -ItemType Directory -Force C:\dev | Out-Null
Expand-Archive -Path "$HOME\Downloads\chsirs.zip" -DestinationPath C:\dev -Force
cd C:\dev\chsirs
dir
```

(If you saved the zip somewhere else, change the `-Path`. If the code is in a Git repository, use `cd C:\dev` then `git clone <repository-url> chsirs` instead.)

`dir` should list:

```
backend   deploy   docs   frontend   shared
.dockerignore  .gitattributes  .gitignore  docker-compose.yml  docker-compose.prod.yml  package.json  README.md
```

### 2.2 Install all dependencies (one command)

```powershell
npm install
```

This installs the root tools, then the backend and frontend packages automatically. Expect 2–5 minutes the first time, longer while McAfee scans.

If Windows Firewall asks about **Node.js** at any point, allow it on **Private networks** only.

### 2.3 Create the backend settings file

```powershell
Copy-Item backend\.env.example backend\.env
```

The file already contains working local values. You don't need to change anything:

```
DATABASE_URL=postgres://chsirs:chsirs_local_pw@localhost:5432/chsirs
PORT=4000
SMS_PROVIDER=console          # SMS messages are printed in the terminal; nothing is sent
```

To look at or edit it: `notepad backend\.env` (or open the folder in VS Code with `code .`).

### 2.4 Start PostgreSQL in Docker

Make sure Docker Desktop shows **Engine running**, then:

```powershell
docker compose up -d db
docker compose ps
```

The first run downloads the PostgreSQL image (about 100 MB). Run `docker compose ps` again until the `db` line shows **(healthy)**, usually after about 10 seconds.

### 2.5 Create the tables and load the sample data

```powershell
npm run db:setup
```

This creates every table and loads a realistic demo county in about 10 seconds:

* 49 sample facilities across Changamwe, Jomvu, Kisauni, Likoni, Mvita and Nyali
* 2,535 staff on the payroll whitelist
* Last quarter (closed) and this quarter (open) survey cycles, with ~3,500 anonymous responses. Dates are relative to the day you run the seed.
* About 9,000 patient exit responses, SCHMT spot-checks and supply-chain flags
* Calculated 100-point scores for both quarters

You can run `npm run db:setup` again at any time to reset everything to this starting point.

---

## 3. Starting the application

```powershell
npm run dev
```

This starts both servers in one window: blue `[API]` lines and green `[WEB]` lines. Leave the window open while you test. Stop both with **Ctrl + C** (answer **Y** if asked "Terminate batch job?").

| What | URL |
|---|---|
| Web app (PWA) | **http://localhost:5173** |
| API health check | http://localhost:4000/api/health (should show `{"status":"ok",…}`) |

If you prefer two windows, run `npm run dev:api` in one PowerShell and `npm run dev:web` in another, both from `C:\dev\chsirs`.

### Every later session

1. Start **Docker Desktop**.
2. `cd C:\dev\chsirs`
3. `docker compose up -d db`
4. `npm run dev`

### Test logins

| Role | Username | Password | Lands on |
|---|---|---|---|
| County Admin | `admin` | `Admin@2026!` | Dashboard |
| SCHMT Inspector (Kisauni) | `schmt.kisauni` | `Schmt@2026!` | Spot-check form |
| Other SCHMT inspectors | `schmt.likoni`, `schmt.mvita`, `schmt.nyali`, `schmt.jomvu`, `schmt.changamwe` | `Schmt@2026!` | Spot-check form |
| Facility In-charge (Mwakirunge) | `incharge.mwakirunge` | `Incharge@2026!` | Supply-chain flags |

### Test staff Payroll Numbers (not yet submitted)

| P/No | National ID | Facility | Use it for |
|---|---|---|---|
| `100001` | `30000001` | Coast General Teaching & Referral Hospital | Step 4.1: normal submission and duplicate block |
| `100002` | `30000002` | Mwakirunge Dispensary (rural) | Step 4.2: offline submission |
| `100003` | `30000003` | Likoni Sub-County Hospital | Spare / CSV check |
| `102055`, `102056` | – | Mwakirunge Dispensary | Step 4.5: watch the privacy mask lift |

---

## 4. End-to-end manual testing walkthrough

Use Chrome. To see the phone layout:

1. Press **F12** to open DevTools.
2. Press **Ctrl + Shift + M** (Toggle device toolbar).
3. Pick a phone such as **Pixel 7** from the list at the top.

### ☐ 4.1 Staff survey and duplicate block

1. Go to http://localhost:5173 and choose **I work at a county facility**.
2. Enter `100001` and click **Continue**. The facility is pre-filled with Coast General.
3. Tap **EN | SW** in the header. Every question switches to Kiswahili and back.
4. Complete the 5 steps. On step 2, pick three bottlenecks: the remaining options grey out and a note says you have chosen 3. Untick one to change your choice.
5. On step 5, nominate a colleague (optional), then click **Submit my answers**. You see "Asante! Your answers are in."
6. Go back to the start, enter `100001` again and click **Continue**. You see *"Our records show a survey was already submitted for this number in this cycle."* Try the National ID `30000001`: it is blocked too.

**What this proves:** the P/No was checked against the whitelist, `has_submitted` was set, and a salted hash receipt blocks repeats. The answers were stored without your P/No; the automated tests in section 5 check the database directly.

### ☐ 4.2 Offline rural-dispensary submission and auto-sync

1. Open http://localhost:5173/survey, enter `100002` and click **Continue** while still online.
2. In DevTools (**F12**), open the **Network** tab and change **No throttling** to **Offline**.
   The header dot turns **amber** ("Offline – saved locally") and a yellow banner appears.
3. Fill in the survey. On step 1 the facility list still works offline; choose **Mwakirunge Dispensary**. Submit.
4. You see **"Saved on this phone"** and a gold banner: *"1 saved submission waiting to send"*.
   Optional: in DevTools go to **Application → IndexedDB → chsirs-offline → outbox** to see the queued item.
5. Switch the Network dropdown back to **No throttling**.
6. Within a few seconds:
   * the banner turns **blue** (*"All saved submissions have been sent"*);
   * the badge disappears;
   * the page changes to "Asante! Your answers are in.";
   * the `outbox` is empty.

**Optional: open the app with no connection at all.** The production build has the complete service worker. Stop `npm run dev` (**Ctrl + C**), then run:

```powershell
npm run build
Start-Process powershell -ArgumentList '-NoExit','-Command','cd C:\dev\chsirs; npm run dev:api'
npm --prefix frontend run preview
```

Open http://localhost:4173 once while online, then set DevTools to **Offline** and reload. The app still opens.

### ☐ 4.3 Patient exit micro-survey (QR link)

1. Open http://localhost:5173/patient-feedback?facility_id=21. This is exactly the URL inside Mwakirunge Dispensary's QR code.
2. Tap a star/face for staff kindness. The next question appears automatically; tap again.
3. Pick a department, tap the picture the CAPTCHA asks for (for example "tap the fish 🐟"), then **Send**. You see "Thank you! Asante sana!". The screen resets for the next patient after 8 seconds.
4. To see every facility's QR poster: sign in as `admin` → **Patient QR codes** → **Print posters**.

### ☐ 4.4 SCHMT spot-check and Supply-Chain Fairness flag

1. Go to http://localhost:5173/login and sign in as `schmt.kisauni` / `Schmt@2026!`.
2. Choose **Mwakirunge Dispensary**. Answer all 35 items **Yes**, except **"Oxygen available (cylinder/concentrator)" → No**. The bottom bar shows `34/35`.
3. Click **Save spot-check**. You see "Spot-check saved: 34/35" and the failed item is listed.
4. Click **Flag as HQ delay**, describe the problem (for example "Concentrator broken, requisition sent to HQ"), then click **Report a stockout or broken equipment**.
5. Open the **Supply-chain flags** tab. Your new flag shows status **reported**. If you click **Verify HQ delay** yourself you get an error: a second person must verify it.
6. Sign out, sign in as `admin`, go to **Supply-chain flags** and click **Verify HQ delay** on that flag. Its status becomes **verified**.

### ☐ 4.5 County Admin dashboard: scoring maths, privacy mask, CSV export

Sign in as `admin` for all of these.

**a. KPIs and charts.** **Overview** shows:

* total responses, county turnout %, open safety & supply flags and patient feedback this month;
* the top facility in each tier;
* the turnout-by-facility chart (the dashed line is the 60 % threshold);
* the bottleneck charts.

**b. 100-point maths.** Go to **100-point leaderboard** and click **Recalculate scores**, which picks up your step 4.4 spot-check and flag. Click **Mwakirunge Dispensary** to expand its breakdown, then check:

* The seven component lines add up to the **Base score** (out of 90).
* **Equipment (fairness-adjusted)** averages Mwakirunge's two visits this quarter. The verified oxygen flag excuses the oxygen failure in both:

  | Visit | Items passed | With the flag | Without the flag |
  |---|---|---|---|
  | Seeded visit earlier this quarter | 13 of 15 | 13 ÷ 14 × 10 = 9.29 | 13 ÷ 15 × 10 = 8.67 |
  | Your visit in step 4.4 | 14 of 15 | 14 ÷ 14 × 10 = 10 | 14 ÷ 15 × 10 = 9.33 |
  | **Average (the score shown)** | | **9.64** | 9.00 |

* **Turnout** is now 4 of 6 staff (66.7 %) = **6.67** points, after your offline submission in 4.2.
* **Most Improved bonus** is 10, because the base score rose more than 10 % on last quarter. The percentage is shown.
* The eligibility line follows the two rules: **Eligible for awards** only if turnout is 60 % or more **and** every completed month has at least 30 patient responses; otherwise **Not eligible**, with the broken rule named. The demo patient numbers depend on the day the data was loaded, so Mwakirunge can show either result.
* In each tier, the gold **Frontline Champion** and **Most Improved** badges go only to eligible facilities. A facility that won last quarter shows **Locked out**.
* Click **Certificate** next to an award to see the printable Center of Excellence certificate (**Print certificate**).

**c. Small-facility privacy mask.**

1. Go to **Survey insights** and find **Mwakirunge Dispensary**. Its cadre columns read *"🔒 Hidden – fewer than 5 responses"*: 3 seeded responses plus your offline one makes 4.
2. In a new tab, submit one more survey with P/No `102055`, choosing Mwakirunge.
3. Refresh Survey insights. At 5 responses the row is revealed, but any cadre with fewer than 5 people still shows **<5**.

**d. Non-responders CSV.** Go to **Live turnout** and click **Export all non-responders (CSV)**. The file lands in your **Downloads** folder; open it in Excel.

* It lists P/No, name, phone, facility, sub-county and cadre for staff who have **not** submitted.
* `100003` is in it; `100001` and `100002` are not.
* It contains no survey answers.

Each row also has per-facility **CSV** and **SMS reminder** links. SMS reminders are printed in the `npm run dev` window because `SMS_PROVIDER=console`.

**e. Peer nominations.** Go to **Peer nominations**, switch between **Clinical Champions** and **Customer Experience & Support Champions**, and filter by tier.

### ☐ 4.6 Role restrictions

* Sign in as `schmt.kisauni`. The dashboard shows Kisauni facilities only, there is no CSV export or SMS button, and spot-checks can only be filed for Kisauni facilities.
* Sign in as `incharge.mwakirunge`. Only the Supply-chain flags page for Mwakirunge is available.

> **Running the demo in the first few weeks of a quarter?** The seed only creates the current quarter's data up to today. Until the quarter's first month is complete, the "≥ 30 patient responses per month" rule is judged on that partial month, so most facilities show as not yet eligible. Choose the previous quarter in the leaderboard's quarter selector to see a full quarter with awards.

### Optional: try it on your Android phone over Wi-Fi

1. With the laptop and phone on the same Wi-Fi, stop `npm run dev` and run these in two PowerShell windows:
   ```powershell
   npm run dev:api
   ```
   ```powershell
   npm --prefix frontend run dev -- --host
   ```
2. The second window prints a **Network:** address such as `http://192.168.1.23:5173`. Open that on the phone. Allow Node.js through Windows Firewall on **Private networks** if asked.
3. Surveys and the offline queue (turn on aeroplane mode, submit, turn it off) work over Wi-Fi. Installing the app and opening it with no signal at all needs HTTPS, so that part only works on `localhost` or the real HTTPS server.

---

## 5. Running the automated test suite

PostgreSQL must be running (step 2.4). From `C:\dev\chsirs`:

```powershell
npm test
```

The tests create their own database (`chsirs_test`) automatically and never touch your demo data. A passing run ends like this:

```
PASS tests/patientAndRbac.test.js
PASS tests/offlineSync.test.js
PASS tests/privacy.test.js
PASS tests/anonymization.test.js
PASS tests/scoringIntegration.test.js
PASS tests/scoring.test.js

Test Suites: 6 passed, 6 total
Tests:       74 passed, 74 total

 ✓ tests/queue.test.js (8 tests)
 Test Files  1 passed (1)
      Tests  8 passed (8)
```

| Test file | What it proves |
|---|---|
| `backend\tests\anonymization.test.js` | Duplicate P/No and National ID blocking, including 4 simultaneous submits. No P/No, ID, name, phone, IP or user agent anywhere in the database. The receipt is a salted one-way hash. Smuggled extra fields reject the submission. |
| `backend\tests\offlineSync.test.js` | Batch sync outcomes (accepted / duplicate / rejected / retry), idempotent replays, queued timestamps kept |
| `backend\tests\scoring.test.js` | Every rubric formula. Most Improved boundary (10 % yes, 9.98 % no). 60 % turnout gate (60 yes, 59 no). 30-a-month patient gate. Supply-Chain Fairness maths, tiers, No-Repeat Lockout. |
| `backend\tests\scoringIntegration.test.js` | Full pipeline from database rows. Only a **verified** flag reported **before** the visit excuses an item. |
| `backend\tests\privacy.test.js` | Under 5 responses masked, exactly 5 visible, small cadre cells suppressed, comments withheld |
| `backend\tests\patientAndRbac.test.js` | CAPTCHA, honeypot, spam checks, role and sub-county restrictions, account lockout, CSV content and formula-injection protection, Africa's Talking request format |
| `frontend\tests\queue.test.js` | Offline outbox: queues while offline, keeps items on failure, removes them on success, shows notices for rejected items, batching, retry replays |

To run one side only: `npm --prefix backend test` or `npm --prefix frontend test`.

If you see *"Cannot reach PostgreSQL for tests … Is the database running?"*, start Docker Desktop and run `docker compose up -d db`.

---

## 6. Common Windows troubleshooting

### 6.1 "Port already in use" (EADDRINUSE on 4000, 5173 or 5432)

Usually an old `npm run dev` is still running in another window. Close it, or find what holds the port:

```powershell
Get-NetTCPConnection -LocalPort 4000 -State Listen | Select-Object OwningProcess
Get-Process -Id <OwningProcess-number>
Stop-Process -Id <OwningProcess-number> -Force
```

Replace `4000` with `5173` or `5432` as needed. To stop every Node process at once (this also closes other Node apps you may have open):

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
```

If **5432** is taken (Docker says **"Bind for 0.0.0.0:5432 failed: port is already allocated"**), usually another PostgreSQL container is using it. Give CHSIRS port 5433 permanently:

```powershell
docker ps --format "table {{.Names}}\t{{.Ports}}"     # optional: see who holds 5432
docker compose down
Set-Content -Path .env -Value "DB_PORT=5433" -Encoding ascii
(Get-Content backend\.env) -replace 'localhost:5432','localhost:5433' | Set-Content backend\.env -Encoding ascii
docker compose up -d db
docker compose ps                                        # wait for (healthy), PORTS 0.0.0.0:5433->5432/tcp
npm run db:setup
```

The root `.env` is read by Docker Compose automatically, and the tests read the port from `backend\.env`, so this is a one-time change.

### 6.2 "ECONNREFUSED 127.0.0.1:5432" / database connection refused

1. **Docker Desktop must be running**, with **Engine running** shown in green. This is the most common cause after a reboot.
2. Run `docker compose ps`. The `db` line must show **(healthy)**. If it doesn't, run `docker compose up -d db` and wait 10 seconds.
3. Docker shows **"Docker Desktop is unable to start"** or a WSL error: open PowerShell as administrator, run `wsl --update`, restart Windows, and check step 1.1 (virtualization).
4. Still failing, or you see "password authentication failed"? Reset the database. This deletes local demo data only:
   ```powershell
   docker compose down -v
   docker compose up -d db
   npm run db:setup
   ```

### 6.3 The app shows old screens or your changes don't appear (service worker cache)

The PWA caches itself so it can work offline, and during development it can hold on to an old version.

1. In DevTools (**F12**) go to **Application → Service workers**, tick **Update on reload**, then click **Unregister**.
2. Go to **Application → Storage** and click **Clear site data**.
3. Hard reload with **Ctrl + Shift + R**.
4. Check that DevTools → **Network** is not still set to **Offline**.

### 6.4 Other Windows-specific fixes

| Symptom | Fix |
|---|---|
| `npm : … running scripts is disabled on this system` | Run step 1.3 (`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`), then open a new PowerShell |
| `npm install` takes 10+ minutes, or fails with `EPERM` / `EBUSY` / `esbuild` errors | McAfee or OneDrive is locking files. Make sure the project is in `C:\dev\chsirs`, not OneDrive/Desktop. Temporarily pause McAfee **Real-Time Scanning**, or add `C:\dev` to its exclusions. Then delete the `node_modules` folders and run `npm install` again. |
| `'docker' is not recognized` | Start Docker Desktop, wait for **Engine running**, open a **new** PowerShell |
| `npm run dev` says `concurrently` is not recognized | Run `npm install` in `C:\dev\chsirs`, not inside `backend` or `frontend` |
| Login says "Account locked" | 5 wrong passwords lock the account for 15 minutes; or reset with `npm run db:setup` |
| A P/No says "already submitted" when you want to test again | `npm run db:setup` resets all demo data |
| The leaderboard doesn't reflect a new spot-check | Click **Recalculate scores** (scores are quarterly snapshots) |
| You want everything inside Docker instead | `docker compose up -d --build`, then `docker compose exec api node src/db/seed.js`, then open **http://localhost:8080** |
