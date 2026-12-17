-- Hand-set order of leads within their group (drag to reorder)
ALTER TABLE leads ADD COLUMN sort_order INTEGER;
