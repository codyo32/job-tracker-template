# Job Tracker

A private job, client and lead tracker for a freelance photographer, run on Cloudflare
(a Worker with a D1 database). No data comes with it; it starts empty.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="The Jobs tab with sample data: totals across the top, jobs grouped by section, and a to-do sidebar" src="docs/screenshot-light.png">
</picture>

How to use it, and the one-time setup, are in the app's **Instructions** tab
(`public/app.js`, `viewHelp`). In short:

```
npm install
npx wrangler d1 create job-tracker        # paste the id into wrangler.jsonc, and set your address in "routes"
npx wrangler d1 migrations apply job-tracker --remote
npx wrangler deploy
```

Then protect the address with Cloudflare Access so only you can open it.

Try it locally first: `npm run db:migrate`, `npm run db:example` (made-up jobs in every section, leads, clients and to-dos), `npm run dev`.
When you're ready to start for real, click **Remove all sample data** at the top of the Instructions tab.

## Settings to fill in
- `wrangler.jsonc`: `routes` (your address) and `database_id`.
- `public/app.js`, top: `FIELD_NOTES_URL` if you have a Field Notes app; empty hides the button.
- Calendars: connect them in the app on the Calendar tab (no secrets needed). Set your time zone in `TZ` in `worker/index.js`.

## Rules
- Job numbers are never reused, even after a delete.
- Invoices are treated as Net 30: owed turns red and shows under Chase after 30 days.
- Back up before any database change: `npx wrangler d1 export job-tracker --remote --output backup.sql`.
