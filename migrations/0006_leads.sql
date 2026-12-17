-- Leads: people to follow up with, before they become clients.
-- heat: Hot / Warm / Cold. status: Open, Won (became a client), Dead.
CREATE TABLE leads (
  id           INTEGER PRIMARY KEY,
  name         TEXT,
  company      TEXT,
  heat         TEXT NOT NULL DEFAULT 'Warm' CHECK (heat IN ('Hot', 'Warm', 'Cold')),
  status       TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Won', 'Dead')),
  follow_up    TEXT,
  last_contact TEXT,
  notes        TEXT,
  link         TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
