-- Optional letters after a job number, for fixing a mixed-up number: 744 and 744B.
-- Uniqueness moves from job_number alone to job_number + job_suffix.
-- SQLite can't change a UNIQUE constraint in place, so the jobs table is rebuilt.

PRAGMA defer_foreign_keys = true;

CREATE TABLE jobs_new (
  id               INTEGER PRIMARY KEY,
  job_number       INTEGER NOT NULL,
  job_suffix       TEXT NOT NULL DEFAULT '' CHECK (length(job_suffix) <= 3 AND job_suffix NOT GLOB '*[^A-Z]*'),  -- '' or up to 3 capital letters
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
  creative_links   TEXT NOT NULL DEFAULT '[]',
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
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  travel           INTEGER NOT NULL DEFAULT 0 CHECK (travel IN (0, 1)),
  UNIQUE (job_number, job_suffix)
);

INSERT INTO jobs_new (
  id, job_number, client_id, slug, contact, shoot_date, call_time, wrap_time, venue, address, city, coord,
  access_notes, budget, final_invoice, invoice_date, estimate_link, invoice_link, creative_links, notes, stage,
  urgent, finished, invoice_out, paid, paid_source, crew_paid, retouch_due_date, qb_invoice_id, created_at,
  updated_at, travel)
SELECT
  id, job_number, client_id, slug, contact, shoot_date, call_time, wrap_time, venue, address, city, coord,
  access_notes, budget, final_invoice, invoice_date, estimate_link, invoice_link, creative_links, notes, stage,
  urgent, finished, invoice_out, paid, paid_source, crew_paid, retouch_due_date, qb_invoice_id, created_at,
  updated_at, travel
FROM jobs;

DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

CREATE INDEX jobs_client ON jobs(client_id);
CREATE INDEX jobs_shoot_date ON jobs(shoot_date);

CREATE TRIGGER jobs_counter_insert AFTER INSERT ON jobs
BEGIN
  UPDATE counters SET value = NEW.job_number WHERE name = 'job_number' AND value < NEW.job_number;
END;

CREATE TRIGGER jobs_counter_update AFTER UPDATE OF job_number ON jobs
BEGIN
  UPDATE counters SET value = NEW.job_number WHERE name = 'job_number' AND value < NEW.job_number;
END;

CREATE TRIGGER jobs_touch AFTER UPDATE ON jobs
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE jobs SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;
