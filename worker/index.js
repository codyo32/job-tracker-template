// Job Tracker API. Static files in ./public are served before this runs.
//
// GET    /api/data                  everything: { jobs, clients, people, notes, leads, sample }
// POST   /api/sample/clear          delete the rows seed/example.sql added  -> { removed }
// POST   /api/jobs                  new job { client_id? }            -> { job }
// POST   /api/jobs/:id/duplicate    copy with the next number         -> { job, people }
// PATCH  /api/jobs/:id              { field: value, ... }             -> { job }
// DELETE /api/jobs/:id
// POST   /api/clients               { name? }                         -> { client }
// PATCH  /api/clients/:id                                              -> { client }
// POST   /api/people                { job_id, ... }                   -> { person }
// PATCH  /api/people/:id                                               -> { person }
// DELETE /api/people/:id
// POST   /api/notes                 { text }                          -> { note }
// PATCH  /api/notes/:id             { text?, done? }                  -> { note }
// DELETE /api/notes/:id
// POST   /api/leads                 { ... }                           -> { lead }
// PATCH  /api/leads/:id             { field: value, ... }             -> { lead }
// DELETE /api/leads/:id
// GET    /api/calendar              events from the connected calendars   -> { calendars, events }
// POST   /api/calendars             { name, url, color } (tests the link) -> { calendar }
// PATCH  /api/calendars/:id         { name?, color? }                     -> { calendar }
// DELETE /api/calendars/:id                                               -> { calendar } (with url, for Undo)

const STAGES = ["Paperwork", "In Edit", "Retouching", "Need to Bill", "Shipped"];
const STATUSES = ["Active", "Lead", "Inactive"];

const JOB_FIELDS = {
  job_number: "int", job_suffix: "suffix", client_id: "int", slug: "text", contact: "text",
  shoot_date: "date", call_time: "time", wrap_time: "time",
  venue: "text", address: "text", city: "text", coord: "text", access_notes: "text",
  budget: "real", final_invoice: "real", amount_received: "real", invoice_date: "date",
  estimate_link: "text", invoice_link: "text", creative_links: "links", notes: "text",
  stage: "stage", urgent: "bool", finished: "bool", invoice_out: "bool", paid: "bool",
  paid_source: "source", crew_paid: "bool", travel: "bool", retouch_due_date: "date", qb_invoice_id: "text",
};
const CLIENT_FIELDS = {
  name: "name", contact_name: "text", email: "text", phone: "text", address: "text",
  status: "status", client_since: "date", notes: "text", qb_customer_id: "text",
};
const PERSON_FIELDS = {
  name: "text", role: "text", company: "text", phone: "text", email: "text", note: "text",
  is_crew: "bool", agreed_rate: "real", billed_rate: "real",
};

// New number: one past the highest ever used (counter) or present (jobs), whichever is larger.
const NEXT_NUMBER = `(SELECT MAX(
  COALESCE((SELECT value FROM counters WHERE name = 'job_number'), 0),
  COALESCE((SELECT MAX(job_number) FROM jobs), 0)) + 1)`;
const DUP_COPY = ["client_id", "contact", "slug", "budget", "creative_links", "venue", "address", "city", "coord", "access_notes", "travel"];
const LEAD_FIELDS = {
  name: "text", company: "text", heat: "heat", status: "leadstatus",
  follow_up: "date", last_contact: "date", notes: "text", link: "text", sort_order: "int",
};
const NOTE_FIELDS = { text: "name", done: "bool" };
const PERSON_COLS = ["name", "role", "company", "phone", "email", "note", "is_crew", "agreed_rate", "billed_rate"];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function coerce(type, v, key) {
  const bad = (what) => { throw new HttpError(400, `${key}: ${what}`); };
  if (type === "bool") return v ? 1 : 0;
  if (type === "suffix") {
    const s = String(v ?? "").trim().toUpperCase();
    return /^[A-Z]{0,3}$/.test(s) ? s : bad("must be up to 3 letters");
  }
  if (type === "links") {
    if (v == null) return "[]";
    if (!Array.isArray(v)) bad("must be a list");
    return JSON.stringify(v.map((l) => ({ label: String(l?.label ?? ""), url: String(l?.url ?? "") })));
  }
  if (v === "" || v == null) {
    if (type === "name") bad("can't be empty");
    if (type === "stage") return "Paperwork";
    if (type === "status") return "Active";
    if (type === "heat") return "Warm";
    if (type === "leadstatus") return "Open";
    return null;
  }
  switch (type) {
    case "text": return String(v);
    case "name": return String(v).trim() || bad("can't be empty");
    case "int": return Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : bad("must be a whole number");
    case "real": return Number.isFinite(Number(v)) ? Number(v) : bad("must be a number");
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : bad("must be YYYY-MM-DD");
    case "time": return /^\d{2}:\d{2}$/.test(v) ? v : bad("must be HH:MM");
    case "stage": return STAGES.includes(v) ? v : bad(`must be one of ${STAGES.join(", ")}`);
    case "status": return STATUSES.includes(v) ? v : bad(`must be one of ${STATUSES.join(", ")}`);
    case "heat": return ["Hot", "Warm", "Cold"].includes(v) ? v : bad("must be Hot, Warm or Cold");
    case "leadstatus": return ["Open", "Won", "Dead"].includes(v) ? v : bad("must be Open, Won or Dead");
    case "source": return ["hand", "qb"].includes(v) ? v : bad("must be hand or qb");
  }
}

function clean(fields, body) {
  if (!body || typeof body !== "object") throw new HttpError(400, "Expected a JSON object");
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (k in fields) out[k] = coerce(fields[k], v, k);
  }
  return out;
}

const jobOut = (j) => j && { ...j, creative_links: safeJson(j.creative_links) };
const safeJson = (s) => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };

function uniqueError(e) {
  const m = String(e?.message || e);
  if (m.includes("UNIQUE") && m.includes("jobs.job_number")) return "That job number is already used";
  if (m.includes("UNIQUE") && m.includes("clients.name")) return "A client with that name already exists";
  if (m.includes("FOREIGN KEY")) return "That client doesn't exist";
  return null;
}

async function update(db, table, id, data) {
  const keys = Object.keys(data);
  if (!keys.length) return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first();
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ? RETURNING *`;
  return db.prepare(sql).bind(...keys.map((k) => data[k]), id).first();
}

// Retry on the rare number collision (e.g. a row inserted directly at the same moment).
async function withNumberRetry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i < 3 && String(e?.message).includes("jobs.job_number")) continue;
      throw e;
    }
  }
}

const routes = [
  ["GET", /^\/api\/data$/, async (db) => {
    const [jobs, clients, people, notes, leads, sample] = await db.batch([
      db.prepare("SELECT * FROM jobs ORDER BY job_number DESC, job_suffix DESC"),
      db.prepare("SELECT * FROM clients ORDER BY name"),
      db.prepare("SELECT * FROM job_people ORDER BY job_id, id"),
      db.prepare("SELECT * FROM notes WHERE done = 0 ORDER BY id"),
      db.prepare("SELECT * FROM leads ORDER BY id"),
      db.prepare("SELECT kind, COUNT(*) AS n FROM sample_rows GROUP BY kind"),
    ]);
    return {
      jobs: jobs.results.map(jobOut), clients: clients.results, people: people.results, notes: notes.results, leads: leads.results,
      sample: Object.fromEntries(sample.results.map((r) => [r.kind, r.n])),
    };
  }],

  // Remove the example rows. Clients you've since given real jobs are kept.
  // With no jobs left, numbering starts again at 1.
  ["POST", /^\/api\/sample\/clear$/, async (db) => {
    const ids = (kind) => `(SELECT id FROM sample_rows WHERE kind = '${kind}')`;
    const r = await db.batch([
      db.prepare(`DELETE FROM job_people WHERE job_id IN ${ids("job")}`),
      db.prepare(`DELETE FROM jobs WHERE id IN ${ids("job")}`),
      db.prepare(`DELETE FROM clients WHERE id IN ${ids("client")} AND id NOT IN (SELECT client_id FROM jobs WHERE client_id IS NOT NULL)`),
      db.prepare(`DELETE FROM leads WHERE id IN ${ids("lead")}`),
      db.prepare(`DELETE FROM notes WHERE id IN ${ids("note")}`),
      db.prepare("UPDATE counters SET value = 0 WHERE name = 'job_number' AND NOT EXISTS (SELECT 1 FROM jobs)"),
      db.prepare("DELETE FROM sample_rows"),
    ]);
    const n = (i) => r[i].meta.changes;
    return { removed: { jobs: n(1), clients: n(2), leads: n(3), notes: n(4) } };
  }],

  ["POST", /^\/api\/jobs$/, async (db, _, body) => {
    const { client_id = null } = clean({ client_id: "int" }, body || {});
    const job = await withNumberRetry(() =>
      db.prepare(`INSERT INTO jobs (job_number, client_id) VALUES (${NEXT_NUMBER}, ?) RETURNING *`).bind(client_id).first());
    return { job: jobOut(job) };
  }],

  ["POST", /^\/api\/jobs\/(\d+)\/duplicate$/, async (db, [id]) => {
    const src = await db.prepare("SELECT id FROM jobs WHERE id = ?").bind(id).first();
    if (!src) throw new HttpError(404, "Job not found");
    // One batch = one transaction: the copy and its people land together or not at all.
    // After the insert, the counter trigger holds the new job's number.
    const newId = `(SELECT id FROM jobs WHERE job_number = (SELECT value FROM counters WHERE name = 'job_number'))`;
    const [ins] = await withNumberRetry(() => db.batch([
      db.prepare(`INSERT INTO jobs (job_number, ${DUP_COPY.join(", ")})
                  SELECT ${NEXT_NUMBER}, ${DUP_COPY.join(", ")} FROM jobs WHERE id = ? RETURNING *`).bind(id),
      db.prepare(`INSERT INTO job_people (job_id, ${PERSON_COLS.join(", ")})
                  SELECT ${newId}, ${PERSON_COLS.join(", ")} FROM job_people WHERE job_id = ? ORDER BY id`).bind(id),
    ]));
    const job = ins.results[0];
    const people = await db.prepare("SELECT * FROM job_people WHERE job_id = ? ORDER BY id").bind(job.id).all();
    return { job: jobOut(job), people: people.results };
  }],

  ["PATCH", /^\/api\/jobs\/(\d+)$/, async (db, [id], body) => {
    const data = clean(JOB_FIELDS, body);
    if ("paid" in data && !("paid_source" in data)) data.paid_source = data.paid ? "hand" : null;
    const job = await update(db, "jobs", id, data);
    if (!job) throw new HttpError(404, "Job not found");
    return { job: jobOut(job) };
  }],

  ["DELETE", /^\/api\/jobs\/(\d+)$/, async (db, [id]) => {
    await db.batch([
      db.prepare("DELETE FROM job_people WHERE job_id = ?").bind(id),
      db.prepare("DELETE FROM jobs WHERE id = ?").bind(id),
    ]);
    return { ok: true };
  }],

  ["POST", /^\/api\/clients$/, async (db, _, body) => {
    const data = clean(CLIENT_FIELDS, { ...body, name: body?.name || (await freeClientName(db)) });
    const keys = Object.keys(data);
    const client = await db.prepare(`INSERT INTO clients (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")}) RETURNING *`)
      .bind(...keys.map((k) => data[k])).first();
    return { client };
  }],

  ["PATCH", /^\/api\/clients\/(\d+)$/, async (db, [id], body) => {
    const client = await update(db, "clients", id, clean(CLIENT_FIELDS, body));
    if (!client) throw new HttpError(404, "Client not found");
    return { client };
  }],

  ["POST", /^\/api\/people$/, async (db, _, body) => {
    const job_id = coerce("int", body?.job_id, "job_id");
    const data = { job_id, ...clean(PERSON_FIELDS, body) };
    const keys = Object.keys(data);
    const person = await db.prepare(`INSERT INTO job_people (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")}) RETURNING *`)
      .bind(...keys.map((k) => data[k])).first();
    return { person };
  }],

  ["PATCH", /^\/api\/people\/(\d+)$/, async (db, [id], body) => {
    const person = await update(db, "job_people", id, clean(PERSON_FIELDS, body));
    if (!person) throw new HttpError(404, "Person not found");
    return { person };
  }],

  ["DELETE", /^\/api\/people\/(\d+)$/, async (db, [id]) => {
    await db.prepare("DELETE FROM job_people WHERE id = ?").bind(id).run();
    return { ok: true };
  }],

  ["POST", /^\/api\/notes$/, async (db, _, body) => {
    const { text } = clean({ text: "name" }, { text: String(body?.text ?? "").trim() });
    return { note: await db.prepare("INSERT INTO notes (text) VALUES (?) RETURNING *").bind(text).first() };
  }],

  ["PATCH", /^\/api\/notes\/(\d+)$/, async (db, [id], body) => {
    const note = await update(db, "notes", id, clean(NOTE_FIELDS, body));
    if (!note) throw new HttpError(404, "Note not found");
    return { note };
  }],

  ["POST", /^\/api\/leads$/, async (db, _, body) => {
    const data = clean(LEAD_FIELDS, body || {});
    const keys = Object.keys(data);
    const sql = keys.length
      ? `INSERT INTO leads (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")}) RETURNING *`
      : "INSERT INTO leads DEFAULT VALUES RETURNING *";
    return { lead: await db.prepare(sql).bind(...keys.map((k) => data[k])).first() };
  }],

  ["PATCH", /^\/api\/leads\/(\d+)$/, async (db, [id], body) => {
    const lead = await update(db, "leads", id, clean(LEAD_FIELDS, body));
    if (!lead) throw new HttpError(404, "Lead not found");
    return { lead };
  }],

  ["DELETE", /^\/api\/leads\/(\d+)$/, async (db, [id]) => {
    await db.prepare("DELETE FROM leads WHERE id = ?").bind(id).run();
    return { ok: true };
  }],

  ["POST", /^\/api\/calendars$/, async (db, _, body) => {
    const name = String(body?.name ?? "").trim() || "Calendar";
    const color = CAL_COLORS.includes(body?.color) ? body.color : "red";
    const url = calUrl(body?.url);
    const res = await fetch(url).catch(() => null);
    if (!res?.ok) throw new HttpError(400, "that address didn't open. Copy the whole iCal address again");
    if (!(await res.text()).includes("BEGIN:VCALENDAR")) throw new HttpError(400, "that address isn't an iCal calendar (it should end in .ics)");
    const calendar = await db.prepare("INSERT INTO calendars (name, url, color) VALUES (?, ?, ?) RETURNING id, name, color").bind(name, url, color).first();
    return { calendar };
  }],

  ["PATCH", /^\/api\/calendars\/(\d+)$/, async (db, [id], body) => {
    const sets = [], vals = [];
    if (body?.name != null) { sets.push("name = ?"); vals.push(String(body.name).trim() || "Calendar"); }
    if (body?.color != null) { if (!CAL_COLORS.includes(body.color)) throw new HttpError(400, "color"); sets.push("color = ?"); vals.push(body.color); }
    if (!sets.length) throw new HttpError(400, "Nothing to change");
    const calendar = await db.prepare(`UPDATE calendars SET ${sets.join(", ")} WHERE id = ? RETURNING id, name, color`).bind(...vals, id).first();
    if (!calendar) throw new HttpError(404, "Calendar not found");
    return { calendar };
  }],

  ["DELETE", /^\/api\/calendars\/(\d+)$/, async (db, [id]) => {
    const calendar = await db.prepare("DELETE FROM calendars WHERE id = ? RETURNING name, url, color").bind(id).first();
    return { calendar };
  }],

  ["DELETE", /^\/api\/notes\/(\d+)$/, async (db, [id]) => {
    await db.prepare("DELETE FROM notes WHERE id = ?").bind(id).run();
    return { ok: true };
  }],
];

async function freeClientName(db) {
  const { results } = await db.prepare("SELECT name FROM clients WHERE name LIKE 'New client%'").all();
  const taken = new Set(results.map((r) => r.name));
  let n = 1, name = "New client";
  while (taken.has(name)) name = `New client ${++n}`;
  return name;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });

    if (url.pathname === "/api/calendar" && request.method === "GET") {
      try { return Response.json(await readCalendars(env.DB)); }
      catch (e) { console.error(e); return Response.json({ calendars: [], events: [], error: "Couldn't read the calendars" }); }
    }

    for (const [method, re, handler] of routes) {
      const m = url.pathname.match(re);
      if (!m) continue;
      if (request.method !== method) continue;
      try {
        let body = null;
        if (method === "POST" || method === "PATCH") body = await request.json().catch(() => { throw new HttpError(400, "Invalid JSON"); });
        return Response.json(await handler(env.DB, m.slice(1).map(Number), body));
      } catch (e) {
        if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
        const u = uniqueError(e);
        if (u) return Response.json({ error: u }, { status: 409 });
        console.error(e);
        return Response.json({ error: "Server error" }, { status: 500 });
      }
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },
};

// ---------- Connected calendars (read only) ----------
// Each calendar's private iCal address is kept in the calendars table and never sent to the page.
// Events come back as dates in TZ: { cal: calendar id, title, start, end (exclusive), time }.
const TZ = "America/New_York"; // your time zone (e.g. America/Chicago, America/Los_Angeles, Europe/London)
const CAL_COLORS = ["red", "green", "blue", "ochre", "grey"];

function calUrl(raw) {
  let u = String(raw ?? "").trim().replace(/^webcals?:\/\//i, "https://");
  try { u = new URL(u); } catch { throw new HttpError(400, "paste the calendar's whole iCal address"); }
  if (u.protocol !== "https:") throw new HttpError(400, "the address should start with https://");
  return u.toString();
}

async function readCalendars(db) {
  const { results } = await db.prepare("SELECT id, name, url, color FROM calendars ORDER BY id").all();
  const lists = await Promise.all(results.map(async (c) => {
    try {
      const res = await fetch(c.url, { cf: { cacheTtl: 300, cacheEverything: true } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { ok: true, events: parseIcs(await res.text(), c.id) };
    } catch (e) { console.error(c.name, e.message); return { ok: false, events: [] }; }
  }));
  return {
    calendars: results.map((c, i) => ({ id: c.id, name: c.name, color: c.color, ok: lists[i].ok })),
    events: lists.flatMap((l) => l.events),
  };
}

function parseIcs(text, cal) {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let ev = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { ev = {}; continue; }
    if (line === "END:VEVENT") {
      if (ev && ev.DTSTART && ev.STATUS?.v !== "CANCELLED") events.push(toEvent(ev, cal));
      ev = null; continue;
    }
    if (!ev) continue;
    const m = line.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/);
    if (m && !(m[1] in ev)) ev[m[1]] = { p: m[2], v: m[3] };
  }
  return events;
}

const unescapeIcs = (s) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");
const ymdOf = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const hmOf = (d) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d).replace(":00", "").replace(/\s/g, "").toLowerCase();
const dayAfter = (ymd) => { const n = new Date(ymd + "T12:00:00Z"); n.setUTCDate(n.getUTCDate() + 1); return n.toISOString().slice(0, 10); };

// "20261216" (all day), "20261216T150000Z" (UTC) or "20261216T100000" with TZID (wall time there)
function icsWhen({ p, v }) {
  const d = v.slice(0, 8), date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  if (/VALUE=DATE(;|$)/.test(p) || v.length === 8) return { date, allDay: true };
  const t = v.slice(9, 15), iso = `${date}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}`;
  let at;
  if (v.endsWith("Z")) at = new Date(iso + "Z");
  else {
    const tz = (p.match(/TZID=([^;]+)/) || [])[1] || TZ;
    // Find the UTC instant for that wall time in its zone
    const guess = new Date(iso + "Z");
    const there = new Date(guess.toLocaleString("en-US", { timeZone: tz }));
    const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
    at = new Date(guess.getTime() + (utc - there));
  }
  return { date: ymdOf(at), time: hmOf(at) };
}

function toEvent(ev, cal) {
  const s = icsWhen(ev.DTSTART);
  let end = dayAfter(s.date);
  if (ev.DTEND) {
    const e = icsWhen(ev.DTEND);
    end = s.allDay ? e.date : dayAfter(e.date);
    if (end <= s.date) end = dayAfter(s.date);
  }
  return { cal, title: unescapeIcs(ev.SUMMARY?.v || "(no title)"), start: s.date, end, time: s.allDay ? "" : s.time, recurring: !!ev.RRULE };
}
