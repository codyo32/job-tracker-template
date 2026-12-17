-- Money received so far on a job, for partial payments (deposits, half paid).
-- Owed is worked out at read time: invoice (or budget) minus received.
ALTER TABLE jobs ADD COLUMN amount_received REAL CHECK (amount_received IS NULL OR amount_received >= 0);
