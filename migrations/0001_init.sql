-- Job Tracker schema. Plain columns, nothing computed is stored.
-- Empty values are NULL. Booleans are 0/1. Dates YYYY-MM-DD, times HH:MM (24-hour).

CREATE TABLE clients (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL UNIQUE,
  contact_name   TEXT,
  email          TEXT,
  phone          TEXT,
  address        TEXT,
  status         TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Lead', 'Inactive')),
  client_since   TEXT,
  notes          TEXT,
  qb_customer_id TEXT
);

CREATE TABLE jobs (
  id               INTEGER PRIMARY KEY,
  job_number       INTEGER NOT NULL UNIQUE,
  client_id        INTEGER REFERENCES clients(id),
  slug             TEXT,
  contact          TEXT,
  shoot_date       TEXT,
  call_time        TEXT,
  wrap_time        TEXT,
  venue            TEXT,
  address          TEXT,
  city             TEXT,
  coord            TEXT,
  access_notes     TEXT,
  budget           REAL,
  final_invoice    REAL,
  invoice_date     TEXT,
  estimate_link    TEXT,
  invoice_link     TEXT,
  creative_links   TEXT NOT NULL DEFAULT '[]',  -- JSON array of {"label": "", "url": ""}
  notes            TEXT,
  stage            TEXT NOT NULL DEFAULT 'Paperwork'
                   CHECK (stage IN ('Paperwork', 'In Edit', 'Retouching', 'Need to Bill', 'Shipped')),
  urgent           INTEGER NOT NULL DEFAULT 0 CHECK (urgent IN (0, 1)),
  finished         INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1)),
  invoice_out      INTEGER NOT NULL DEFAULT 0 CHECK (invoice_out IN (0, 1)),
  paid             INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)),
  paid_source      TEXT CHECK (paid_source IN ('hand', 'qb')),
  crew_paid        INTEGER NOT NULL DEFAULT 0 CHECK (crew_paid IN (0, 1)),
  retouch_due_date TEXT,
  qb_invoice_id    TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX jobs_client ON jobs(client_id);
CREATE INDEX jobs_shoot_date ON jobs(shoot_date);

CREATE TABLE job_people (
  id          INTEGER PRIMARY KEY,
  job_id      INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name        TEXT,
  role        TEXT,
  company     TEXT,
  phone       TEXT,
  email       TEXT,
  note        TEXT,
  is_crew     INTEGER NOT NULL DEFAULT 0 CHECK (is_crew IN (0, 1)),
  agreed_rate REAL,  -- what you pay them
  billed_rate REAL   -- what the client is billed
);
CREATE INDEX job_people_job ON job_people(job_id);

-- Highest job number ever used, so numbers are never reused after a delete.
-- New job number = MAX(this, MAX(jobs.job_number)) + 1. Kept current by the triggers below,
-- including when jobs are inserted or renumbered directly in SQL.
CREATE TABLE counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
INSERT INTO counters (name, value) VALUES ('job_number', 0);

CREATE TRIGGER jobs_counter_insert AFTER INSERT ON jobs
BEGIN
  UPDATE counters SET value = NEW.job_number WHERE name = 'job_number' AND value < NEW.job_number;
END;

CREATE TRIGGER jobs_counter_update AFTER UPDATE OF job_number ON jobs
BEGIN
  UPDATE counters SET value = NEW.job_number WHERE name = 'job_number' AND value < NEW.job_number;
END;

-- Keep updated_at current even for edits made straight in SQL
CREATE TRIGGER jobs_touch AFTER UPDATE ON jobs
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE jobs SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;
