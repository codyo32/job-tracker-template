-- Example data so you can see how everything works: two jobs in every section of the Jobs tab,
-- two leads in each group, a few clients and to-dos. All names are made up.
-- Dates are set relative to the day you load it, so it always looks current.
--   npm run db:example                       (local)
--   npx wrangler d1 execute job-tracker --remote --file seed/example.sql   (live, optional)
-- When you're ready to start for real, click "Remove all sample data" at the top of the Instructions tab.
-- Load it into an empty database only: it uses fixed ids 1-12.

INSERT INTO clients (id, name, contact_name, email, status, client_since, notes) VALUES
  (1, 'Example Agency',        'Alex Sample',  'alex@example.com',  'Active',   date('now', '-2 years'), 'Books 3 or 4 shoots a year. Prefers invoices at the end of the month.'),
  (2, 'Sample Magazine',       'Jordan Test',  'jordan@example.com', 'Active',  date('now', '-1 year'),  'Editorial rates. Photo editor is the contact.'),
  (3, 'Demo Hotel Group',      'Casey Demo',   'casey@example.com',  'Active',  date('now', '-8 months'), NULL),
  (4, 'Placeholder Brewing Co', 'Riley Example', 'riley@example.com', 'Inactive', date('now', '-3 years'), 'Haven''t worked together in a while.');

-- Coming up: shoot date ahead
INSERT INTO jobs (id, job_number, client_id, slug, contact, shoot_date, call_time, venue, city, stage, budget, notes) VALUES
  (1, 1, 1, 'Spring Campaign', 'Alex Sample', date('now', '+12 days'), '08:00', 'Example Studio', 'Springfield', 'Paperwork', 6500, 'Estimate approved. Waiting on the shot list.'),
  (2, 2, 3, 'Lobby + Rooms', 'Casey Demo', date('now', '+30 days'), '07:30', 'Demo Hotel', 'Portland, ME', 'Paperwork', 4200, NULL);
-- In post: shot, still editing
INSERT INTO jobs (id, job_number, client_id, slug, contact, shoot_date, stage, budget, retouch_due_date) VALUES
  (3, 3, 2, 'Chef Portrait', 'Jordan Test', date('now', '-6 days'), 'In Edit', 1800, NULL),
  (4, 4, 1, 'Product Shots', 'Alex Sample', date('now', '-10 days'), 'Retouching', 3200, date('now', '+4 days'));
-- To bill: wrapped, no invoice yet
INSERT INTO jobs (id, job_number, client_id, slug, contact, shoot_date, stage, finished, budget) VALUES
  (5, 5, 3, 'Restaurant Opening', 'Casey Demo', date('now', '-20 days'), 'Need to Bill', 1, 2500),
  (6, 6, 2, 'Feature Story', 'Jordan Test', date('now', '-25 days'), 'Shipped', 1, 1500);
-- Waiting on money: invoiced, not paid (one late, one with a deposit in)
INSERT INTO jobs (id, job_number, client_id, slug, contact, shoot_date, stage, finished, invoice_out, invoice_date, budget, final_invoice, amount_received, notes) VALUES
  (7, 7, 1, 'Team Headshots', 'Alex Sample', date('now', '-50 days'), 'Shipped', 1, 1, date('now', '-45 days'), 2000, 2150, NULL, 'Invoice is 15 days past due. Send a reminder.'),
  (8, 8, 3, 'Event Coverage', 'Casey Demo', date('now', '-14 days'), 'Shipped', 1, 1, date('now', '-8 days'), 5000, 5000, 1500, '$1,500 deposit received.');
-- Crew to pay: client paid, crew not yet
INSERT INTO jobs (id, job_number, client_id, slug, contact, shoot_date, stage, finished, invoice_out, invoice_date, paid, paid_source, crew_paid, budget, final_invoice) VALUES
  (9, 9, 1, 'Fall Lookbook', 'Alex Sample', date('now', '-60 days'), 'Shipped', 1, 1, date('now', '-55 days'), 1, 'hand', 0, 7500, 7800),
  (10, 10, 2, 'Cover Shoot', 'Jordan Test', date('now', '-40 days'), 'Shipped', 1, 1, date('now', '-35 days'), 1, 'hand', 0, 3000, 3000);
-- Done: paid, crew paid
INSERT INTO jobs (id, job_number, client_id, slug, contact, shoot_date, stage, finished, invoice_out, invoice_date, paid, paid_source, crew_paid, budget, final_invoice) VALUES
  (11, 11, 4, 'Can Labels', 'Riley Example', date('now', '-120 days'), 'Shipped', 1, 1, date('now', '-110 days'), 1, 'hand', 1, 2200, 2200),
  (12, 12, 3, 'Website Refresh', 'Casey Demo', date('now', '-90 days'), 'Shipped', 1, 1, date('now', '-85 days'), 1, 'hand', 1, 3800, 4000);

-- Crew and contacts on jobs (Owed to Crew comes from crew with an agreed rate)
INSERT INTO job_people (job_id, name, role, is_crew, agreed_rate, billed_rate) VALUES
  (1, 'Sam Assistant', 'Assistant', 1, 450, 550),
  (8, 'Sam Assistant', 'Assistant', 1, 450, 550),
  (9, 'Sam Assistant', 'Assistant', 1, 500, 600),
  (9, 'Morgan Stylist', 'Stylist', 1, 800, 950),
  (10, 'Taylor Tech', 'Digital tech', 1, 600, 700),
  (12, 'Sam Assistant', 'Assistant', 1, 450, 550);
INSERT INTO job_people (job_id, name, role, company, email) VALUES
  (1, 'Alex Sample', 'Art director', 'Example Agency', 'alex@example.com'),
  (2, 'Casey Demo', 'Marketing', 'Demo Hotel Group', 'casey@example.com');

-- Leads: two in each group, plus one won and one dead
INSERT INTO leads (id, name, company, heat, status, last_contact, follow_up, notes, sort_order) VALUES
  (1, 'Jamie Prospect', 'Sample Outfitters', 'Hot', 'Open', date('now', '-16 days'), date('now', '-2 days'), 'Asked for rates for a spring catalog. Follow up is overdue.', 1),
  (2, 'Drew Lead', 'Example Architects', 'Hot', 'Open', date('now', '-5 days'), date('now', '+9 days'), 'Sent portfolio. They have a building finishing in the summer.', 2),
  (3, 'Avery Contact', 'Test Distillery', 'Warm', 'Open', date('now', '-20 days'), date('now', '+10 days'), 'Met at a trade show.', 1),
  (4, 'Quinn Maybe', 'Demo University', 'Warm', 'Open', date('now', '-35 days'), date('now', '-5 days'), 'Marketing team is hiring. Check back.', 2),
  (5, 'Parker Someday', 'Sample Resort', 'Cold', 'Open', date('now', '-60 days'), date('now', '+30 days'), 'Budget next year, maybe.', 1),
  (6, 'Reese Later', 'Example Foods', 'Cold', 'Open', date('now', '-80 days'), date('now', '+10 days'), NULL, 2),
  (7, 'Jordan Test', 'Sample Magazine', 'Hot', 'Won', date('now', '-1 year'), NULL, 'Became a client.', NULL),
  (8, 'Sky Gone', 'Placeholder Gym', 'Warm', 'Dead', date('now', '-200 days'), NULL, 'Went with someone in-house.', NULL);

-- To-dos in the sidebar
INSERT INTO notes (id, text, done) VALUES
  (1, 'Order more memory cards', 0),
  (2, 'Update portfolio with the Fall Lookbook', 0),
  (3, 'Renew insurance certificate', 1);

-- Mark all of the above as sample data, for the "Remove all sample data" button
INSERT INTO sample_rows (kind, id) SELECT 'job', id FROM jobs WHERE id BETWEEN 1 AND 12;
INSERT INTO sample_rows (kind, id) SELECT 'client', id FROM clients WHERE id BETWEEN 1 AND 4;
INSERT INTO sample_rows (kind, id) SELECT 'lead', id FROM leads WHERE id BETWEEN 1 AND 8;
INSERT INTO sample_rows (kind, id) SELECT 'note', id FROM notes WHERE id BETWEEN 1 AND 3;
