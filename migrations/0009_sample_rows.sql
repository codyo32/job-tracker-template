-- Rows that came from seed/example.sql, so "Remove all sample data" deletes only those.
CREATE TABLE sample_rows (
  kind TEXT NOT NULL CHECK (kind IN ('job', 'client', 'lead', 'note')),
  id INTEGER NOT NULL,
  PRIMARY KEY (kind, id)
);
