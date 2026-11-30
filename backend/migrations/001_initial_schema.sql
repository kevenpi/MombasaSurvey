-- CHSIRS initial schema
-- Design rule: nothing in survey_responses, peer_nominations or submission_receipts
-- may reference eligible_staff, a payroll number, a national ID or an IP address.

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

-- ---------------------------------------------------------------- reference data
CREATE TABLE facilities (
  id            SERIAL PRIMARY KEY,
  code          VARCHAR(20)  NOT NULL UNIQUE,
  name          VARCHAR(160) NOT NULL,
  sub_county    VARCHAR(40)  NOT NULL,
  kephl_level   SMALLINT     NOT NULL CHECK (kephl_level BETWEEN 2 AND 5),
  -- Peer tier: 1 = Dispensaries (L2), 2 = Health Centres (L3), 3 = Sub-County & Referral (L4/L5)
  peer_tier     SMALLINT GENERATED ALWAYS AS (
                  CASE WHEN kephl_level = 2 THEN 1 WHEN kephl_level = 3 THEN 2 ELSE 3 END
                ) STORED,
  is_rural      BOOLEAN      NOT NULL DEFAULT FALSE,
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_facilities_tier ON facilities (peer_tier);
CREATE INDEX idx_facilities_subcounty ON facilities (sub_county);

-- ---------------------------------------------------------------- users & RBAC
CREATE TYPE user_role AS ENUM ('county_admin', 'schmt_inspector', 'facility_incharge');

CREATE TABLE users (
  id             SERIAL PRIMARY KEY,
  username       VARCHAR(60)  NOT NULL UNIQUE,
  password_hash  VARCHAR(100) NOT NULL,
  full_name      VARCHAR(120) NOT NULL,
  role           user_role    NOT NULL,
  sub_county     VARCHAR(40),                         -- scope for SCHMT inspectors
  facility_id    INTEGER REFERENCES facilities(id),   -- scope for facility in-charges
  phone          VARCHAR(20),
  active         BOOLEAN      NOT NULL DEFAULT TRUE,
  failed_logins  SMALLINT     NOT NULL DEFAULT 0,
  locked_until   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT schmt_needs_subcounty CHECK (role <> 'schmt_inspector' OR sub_county IS NOT NULL),
  CONSTRAINT incharge_needs_facility CHECK (role <> 'facility_incharge' OR facility_id IS NOT NULL)
);

-- ---------------------------------------------------------------- survey cycles
CREATE TABLE survey_cycles (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(80) NOT NULL,
  quarter     CHAR(7)     NOT NULL UNIQUE CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  opens_on    DATE        NOT NULL,
  closes_on   DATE        NOT NULL,
  is_active   BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- At most one active cycle
CREATE UNIQUE INDEX one_active_cycle ON survey_cycles (is_active) WHERE is_active;

-- ---------------------------------------------------------------- staff whitelist (identifiable)
CREATE TABLE eligible_staff (
  id             SERIAL PRIMARY KEY,
  payroll_no     VARCHAR(20)  NOT NULL UNIQUE,
  national_id    VARCHAR(12)  UNIQUE,
  full_name      VARCHAR(120) NOT NULL,
  phone          VARCHAR(20),
  facility_id    INTEGER      NOT NULL REFERENCES facilities(id),
  cadre          VARCHAR(30)  NOT NULL,
  active         BOOLEAN      NOT NULL DEFAULT TRUE,
  -- Requirement: has_submitted flag for the active cycle. Deliberately NO timestamp column
  -- (a submission time could be joined against response times to de-anonymise).
  has_submitted  BOOLEAN      NOT NULL DEFAULT FALSE
);
CREATE INDEX idx_staff_facility ON eligible_staff (facility_id) WHERE active;
CREATE INDEX idx_staff_nonresponders ON eligible_staff (facility_id) WHERE active AND NOT has_submitted;

-- Aggregate turnout counters per cycle & home facility (no individual link).
CREATE TABLE cycle_turnout (
  cycle_id         INTEGER NOT NULL REFERENCES survey_cycles(id) ON DELETE CASCADE,
  facility_id      INTEGER NOT NULL REFERENCES facilities(id),
  eligible_count   INTEGER NOT NULL DEFAULT 0,
  submitted_count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (cycle_id, facility_id)
);

-- One-way salted (HMAC-SHA256 with server-only pepper) hash: duplicate guard, never reversible from DB alone.
CREATE TABLE submission_receipts (
  cycle_id       INTEGER  NOT NULL REFERENCES survey_cycles(id) ON DELETE CASCADE,
  identity_hash  CHAR(64) NOT NULL,
  PRIMARY KEY (cycle_id, identity_hash)
);

-- ---------------------------------------------------------------- anonymous survey data
CREATE TABLE survey_responses (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),  -- random, not sequential
  cycle_id           INTEGER  NOT NULL REFERENCES survey_cycles(id),
  facility_id        INTEGER  NOT NULL REFERENCES facilities(id),  -- self-reported
  facility_level     CHAR(2)  NOT NULL,
  cadre              VARCHAR(30) NOT NULL,
  tenure             VARCHAR(10) NOT NULL,
  bottlenecks        TEXT[]   NOT NULL,
  delay_points       TEXT[]   NOT NULL,
  customer_service   JSONB    NOT NULL,   -- {cs_respect: 1-5, ...}
  teamwork           JSONB    NOT NULL,   -- {tw_support: 1-5, ...}
  service_comment    VARCHAR(200),
  safety_frequency   JSONB    NOT NULL,   -- {sf_*: 0-3}
  safety_culture     JSONB    NOT NULL,   -- {sc_*: 1-5}
  reports_made       SMALLINT NOT NULL,   -- 0,1,3,6 (bucket floor)
  safety_comment     VARCHAR(200),
  motivators         TEXT[]   NOT NULL,
  team_split         VARCHAR(20) NOT NULL,
  tier_fairness      VARCHAR(20) NOT NULL,
  metrics            TEXT[]   NOT NULL,
  distrust_factors   TEXT[]   NOT NULL,
  final_advice       VARCHAR(200),
  teamwork_score     NUMERIC(3,2) NOT NULL,  -- mean of teamwork items, 1-5
  language           CHAR(2)  NOT NULL DEFAULT 'en',
  submitted_on       DATE     NOT NULL DEFAULT CURRENT_DATE   -- day precision only
);
CREATE INDEX idx_responses_cycle_facility ON survey_responses (cycle_id, facility_id);

CREATE TABLE peer_nominations (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id       INTEGER NOT NULL REFERENCES survey_cycles(id),
  facility_id    INTEGER NOT NULL REFERENCES facilities(id),
  nominee_name   VARCHAR(100) NOT NULL,
  nominee_role   VARCHAR(30)  NOT NULL,
  category       VARCHAR(20)  NOT NULL CHECK (category IN ('clinical', 'customer_support')),
  reason         VARCHAR(200) NOT NULL,
  submitted_on   DATE NOT NULL DEFAULT CURRENT_DATE
);
CREATE INDEX idx_nominations_cycle ON peer_nominations (cycle_id, category);

-- Idempotency keys for offline sync retries (hash of client UUID only).
CREATE TABLE sync_idempotency (
  key_hash    CHAR(64) PRIMARY KEY,
  outcome     VARCHAR(20) NOT NULL,
  created_on  DATE NOT NULL DEFAULT CURRENT_DATE
);

-- ---------------------------------------------------------------- patient exit survey
CREATE TABLE patient_feedback (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id        INTEGER  NOT NULL REFERENCES facilities(id),
  courtesy_rating    SMALLINT NOT NULL CHECK (courtesy_rating BETWEEN 1 AND 5),
  clarity_rating     SMALLINT NOT NULL CHECK (clarity_rating BETWEEN 1 AND 5),
  department         VARCHAR(20) NOT NULL,
  comment            VARCHAR(150),
  language           CHAR(2)  NOT NULL DEFAULT 'en',
  via_offline_sync   BOOLEAN  NOT NULL DEFAULT FALSE,
  submitted_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_patient_facility_time ON patient_feedback (facility_id, submitted_at);

CREATE TABLE captcha_nonces (
  nonce       CHAR(32) PRIMARY KEY,
  used_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- SCHMT spot-checks & fairness
CREATE TABLE spot_checks (
  id                 SERIAL PRIMARY KEY,
  facility_id        INTEGER NOT NULL REFERENCES facilities(id),
  inspector_id       INTEGER NOT NULL REFERENCES users(id),
  visit_date         DATE    NOT NULL,
  ipc_results        JSONB   NOT NULL,   -- {item_key: true|false}
  equipment_results  JSONB   NOT NULL,
  ipc_passed         SMALLINT NOT NULL,
  ipc_total          SMALLINT NOT NULL,
  equipment_passed   SMALLINT NOT NULL,
  equipment_total    SMALLINT NOT NULL,
  notes              VARCHAR(500),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_spotchecks_facility_date ON spot_checks (facility_id, visit_date);

CREATE TYPE flag_status AS ENUM ('reported', 'verified', 'rejected', 'resolved');

CREATE TABLE fairness_flags (
  id             SERIAL PRIMARY KEY,
  facility_id    INTEGER NOT NULL REFERENCES facilities(id),
  item_key       VARCHAR(40) NOT NULL,     -- an equipment/triage checklist key
  category       VARCHAR(20) NOT NULL CHECK (category IN ('stockout', 'broken_equipment')),
  description    VARCHAR(300) NOT NULL,
  hq_reference   VARCHAR(60),              -- requisition / work-order number
  status         flag_status NOT NULL DEFAULT 'reported',
  reported_by    INTEGER NOT NULL REFERENCES users(id),
  reported_on    DATE    NOT NULL DEFAULT CURRENT_DATE,
  verified_by    INTEGER REFERENCES users(id),
  verified_on    DATE,
  resolved_on    DATE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_flags_facility_status ON fairness_flags (facility_id, status);

-- ---------------------------------------------------------------- scoring snapshots
CREATE TABLE quarterly_scores (
  facility_id            INTEGER NOT NULL REFERENCES facilities(id),
  quarter                CHAR(7) NOT NULL,
  peer_tier              SMALLINT NOT NULL,
  patient_rating_pts     NUMERIC(5,2) NOT NULL,
  complaint_wait_pts     NUMERIC(5,2) NOT NULL,
  ipc_pts                NUMERIC(5,2) NOT NULL,
  equipment_pts          NUMERIC(5,2) NOT NULL,
  safety_reporting_pts   NUMERIC(5,2) NOT NULL,
  teamwork_pts           NUMERIC(5,2) NOT NULL,
  turnout_pts            NUMERIC(5,2) NOT NULL,
  base_score             NUMERIC(5,2) NOT NULL,
  improvement_pct        NUMERIC(7,2),
  improved_bonus         NUMERIC(5,2) NOT NULL DEFAULT 0,
  total_score            NUMERIC(5,2) NOT NULL,
  turnout_rate           NUMERIC(5,4) NOT NULL,
  patient_responses      INTEGER NOT NULL,
  min_monthly_patient    INTEGER NOT NULL,
  eligible               BOOLEAN NOT NULL,
  ineligible_reasons     TEXT[] NOT NULL DEFAULT '{}',
  locked_out             BOOLEAN NOT NULL DEFAULT FALSE,
  award                  VARCHAR(20) CHECK (award IN ('top_scoring', 'most_improved')),
  tier_rank              INTEGER,
  notes                  TEXT[] NOT NULL DEFAULT '{}',
  computed_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (facility_id, quarter)
);
CREATE INDEX idx_scores_quarter_tier ON quarterly_scores (quarter, peer_tier, total_score DESC);

-- ---------------------------------------------------------------- SMS & audit
CREATE TABLE sms_messages (
  id                   SERIAL PRIMARY KEY,
  recipient            VARCHAR(20) NOT NULL,
  message              VARCHAR(480) NOT NULL,
  purpose              VARCHAR(20) NOT NULL CHECK (purpose IN ('invite', 'reminder', 'other')),
  provider             VARCHAR(20) NOT NULL,
  status               VARCHAR(30) NOT NULL,
  provider_message_id  VARCHAR(80),
  cost                 VARCHAR(30),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sms_provider_id ON sms_messages (provider_message_id);

CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id),
  action      VARCHAR(60) NOT NULL,
  details     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_time ON audit_log (created_at DESC);
