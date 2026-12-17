-- Travel jobs get a Field Notes link; local jobs don't need one.
ALTER TABLE jobs ADD COLUMN travel INTEGER NOT NULL DEFAULT 0 CHECK (travel IN (0, 1));
