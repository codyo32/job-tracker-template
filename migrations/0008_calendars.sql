-- Calendars connected on the Calendar tab (read-only iCal links: Google, Apple, Outlook)
CREATE TABLE calendars (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,          -- private iCal address; never sent back to the page
  color TEXT NOT NULL DEFAULT 'red',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
