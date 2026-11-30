# CHSIRS – Production Deployment & Operations Plan

## 1. Hosting recommendation

**Load profile:** ~2,500 staff submitting once a quarter, plus patient feedback from 49 facilities (roughly 3,000–6,000 exit surveys a month). Peak load is a few requests per second. A single small server is enough.

| Item | Recommendation |
|---|---|
| Server | 1 VPS, 2 vCPU, 4 GB RAM, 60–80 GB SSD, Ubuntu 24.04 LTS |
| Location | **In Kenya** (see data-protection note), e.g. the county's own data centre, the Konza National Data Centre, or a Kenyan cloud/VPS provider |
| Domain | A county sub-domain such as `chsirs.mombasa.go.ke` (A record → server IP) |
| Off-site backups | A second location: another Kenyan provider's object storage, or a county-owned NAS reached over SSH |
| Ongoing cost drivers | VPS rental, bulk SMS (≈ 2,500 invites + reminders per quarter), domain. No paid software licences. |

> **Data protection (Kenya).** Health-related personal data is sensitive under the Data Protection Act, 2019. Regulation 26 of the Data Protection (General) Regulations, 2021 requires data processed for listed strategic-interest purposes — which include providing primary or secondary health care — to be processed in Kenya or to keep a current copy in a Kenyan data centre. Whether a staff-feedback system falls inside that purpose is a legal call, but hosting in Kenya removes the question. County departments must also register with the ODPC as data controllers. Ask the county's legal office / Data Protection Officer to confirm registration and complete a Data Protection Impact Assessment before launch. This guide is not legal advice.

## 2. Server preparation (once)

```bash
# As root on a fresh Ubuntu 24.04 server
adduser chsirs && usermod -aG sudo chsirs
apt update && apt -y upgrade
apt -y install ufw fail2ban unattended-upgrades git
dpkg-reconfigure -plow unattended-upgrades          # automatic security patches

# Firewall: only SSH + web
ufw default deny incoming && ufw default allow outgoing
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable

# SSH hardening: key-only login, no root login
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/; s/^#\?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart ssh

# Docker Engine + Compose plugin (official convenience script)
curl -fsSL https://get.docker.com | sh
usermod -aG docker chsirs
timedatectl set-timezone Africa/Nairobi
```

Add your SSH public key to `/home/chsirs/.ssh/authorized_keys` **before** disabling password login.

## 3. Deploy

```bash
# As user chsirs
git clone <your-county-git-url> chsirs && cd chsirs     # or upload and unzip the release
cp deploy/.env.production.example .env.production
nano .env.production       # fill DOMAIN, ACME_EMAIL and every secret:
                           #   openssl rand -base64 48   (run once per secret)

docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml ps
```

Caddy obtains the Let's Encrypt certificate automatically the first time `https://<DOMAIN>` is requested (DNS must already point at the server and ports 80/443 must be open).

Tip – save typing with an alias:
```bash
echo "alias dc='docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml'" >> ~/.bashrc && source ~/.bashrc
```

### First-time data load (production — do NOT run the demo seed)

1. Load the official facility list (KMHFL extract) into `facilities`. Easiest: edit `backend/src/data/facilities.js` with real names/levels and codes, then run a one-off insert, or insert via `dc exec db psql -U chsirs chsirs`.
2. Create the first County Admin:
   ```bash
   dc exec api node -e "const b=require('bcryptjs');const {query,pool}=require('./src/db/pool');query(\"INSERT INTO users (username,password_hash,full_name,role) VALUES (\$1,\$2,\$3,'county_admin')\",['admin.health',b.hashSync(process.argv[1],12),'County Health Admin']).then(()=>pool.end())" 'A-Long-Unique-Passphrase-2026'
   ```
   Create SCHMT users the same way with `role='schmt_inspector'` and a `sub_county`.
3. Open the first survey cycle: `POST /api/admin/cycles` `{"name":"Q1 2027 Staff Survey","quarter":"2027-Q1","opensOn":"2027-01-05","closesOn":"2027-03-20"}`.
4. Upload the payroll whitelist: `POST /api/admin/staff/import?mode=replace` with the CSV (template: `docs/staff-import-template.csv`).
5. Print facility QR posters from **Admin → Patient QR codes**.

### Updating to a new release
```bash
git pull && dc up -d --build      # migrations run automatically when the API starts
```

## 4. Security hardening checklist

| Area | What is in place | What you must do |
|---|---|---|
| Transport | Caddy auto-HTTPS, HSTS, HTTP→HTTPS redirect | Keep ports 80/443 open for renewals |
| Headers | CSP, X-Frame-Options, nosniff, Referrer-Policy (Nginx + Caddy + Helmet) | – |
| Secrets | Required in production (API refuses to start without them) | Unique random values; never commit `.env.production` |
| Identity pepper | Only in API env | Store a copy in the county password vault. **Losing it does not lose data, but changing it mid-cycle would let people resubmit.** |
| Database | Not exposed to the internet in production; separate container | Restrict who can `docker exec` into the DB |
| Auth | bcrypt passwords, 8-hour JWT, lockout after 5 failures, login rate limit | Enforce long passphrases; disable users who leave (`UPDATE users SET active=false`) |
| Abuse | Rate limits on verify, patient feedback, sync; picture CAPTCHA + honeypot | Review `patient_feedback.via_offline_sync` share monthly |
| Privacy | No IP/user-agent logging anywhere; anonymous tables; small-cell suppression | Do not add analytics/tracking scripts; keep Caddy access logs off |
| Audit | `audit_log` records logins, exports, SMS sends, flag decisions, score runs | Review quarterly |
| OS | unattended-upgrades, UFW, fail2ban | Reboot monthly for kernel updates |

## 5. Backups and restore

The `backup` service in `docker-compose.prod.yml` runs `deploy/backup.sh` every night at 02:00 (Nairobi time):

* `pg_dump --format=custom`, verified with `pg_restore --list` before it is kept.
* Retention: 14 daily + 8 weekly (Sunday) copies in `./backups/` on the host.

**Off-site copy (required).** Add a host cron job, for example with `rclone` to S3-compatible storage hosted in Kenya, or `rsync` to a county server:
```bash
crontab -e
# 03:30 every night – push backups off the server
30 3 * * * rsync -az --delete /home/chsirs/chsirs/backups/ backup@county-nas:/backups/chsirs/
```

**Run a backup now:** `dc exec backup sh /usr/local/bin/backup.sh`

**Restore:** `sh deploy/restore.sh backups/daily/chsirs_YYYY-MM-DD_HHMM.dump` (asks you to type RESTORE).

**Test the restore every quarter** on a spare machine: a backup you have never restored is not a backup.

The identity pepper and other secrets are **not** in the database dump — keep `.env.production` backed up separately in the county password vault.

## 6. Connecting Africa's Talking SMS

1. Create an account at africastalking.com and open the **Sandbox** app first.
2. In the sandbox, go to Settings → API Key → generate a key.
3. Locally, put in `backend/.env`:
   ```
   SMS_PROVIDER=africastalking
   AT_USERNAME=sandbox
   AT_API_KEY=<sandbox key>
   ```
   Restart the API. From **Admin → Live turnout**, click **SMS reminder** for one facility. Sandbox messages are not delivered to phones; open the Africa's Talking **simulator** in the dashboard to see them. Every attempt is also logged in the `sms_messages` table.
4. **Go live:** create a live app, top up airtime/SMS credit, generate a live API key and set `AT_USERNAME=<your live app username>`, `AT_API_KEY=<live key>` in `.env.production`.
5. **Sender ID:** apply for an alphanumeric sender ID (e.g. `MSA_HEALTH`) in the Africa's Talking dashboard. Networks approve it separately; allow up to about two weeks. Then set `AT_SENDER_ID=MSA_HEALTH`. Until approved, leave it blank to use the shared short code.
6. **Delivery reports:** in the dashboard (SMS → Callback URLs → Delivery Reports) set
   `https://<DOMAIN>/api/sms/delivery-report?token=<SMS_CALLBACK_TOKEN>`. Statuses update in `sms_messages`.
7. **Never** point a live key at the demo seed data — seed phone numbers are fake but could belong to real people.

Twilio works the same way: `SMS_PROVIDER=twilio` with `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`.

## 7. Quarterly operating calendar

| When | Who | Action |
|---|---|---|
| Week −2 | HR / ICT | Import updated payroll whitelist (`mode=replace`) |
| Week 0 | County Admin | Open the new cycle; send SMS invites |
| Weeks 1–4 | County Admin | Watch **Live turnout**; send reminders to facilities under 60 % |
| Monthly | SCHMT | One unannounced spot-check per facility; verify supply-chain flags |
| Quarter end + 1 week | County Admin | **Recalculate scores**, review ineligibility reasons, print certificates |
| Quarterly | ICT | Restore-test a backup; review `audit_log`; rotate admin passwords if staff changed |

## 8. Monitoring

* Health check: `https://<DOMAIN>/api/health` — add it to a free uptime monitor with SMS/email alerts.
* Logs: `dc logs -f api` (no personal data is logged).
* Disk: `df -h` and `du -sh backups/` monthly.
