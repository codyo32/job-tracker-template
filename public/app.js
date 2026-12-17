// ---------- Settings ----------
// Address of a Field Notes app that takes a job as a #z= link. Leave empty to hide the Field Notes button.
const FIELD_NOTES_URL = "";

"use strict";

// ---------- Data ----------
let db = { jobs: [], clients: [], people: [], notes: [], leads: [] };
let studio = { events: [], calendars: [], loaded: false };
const CAL_COLORS = ["red", "green", "blue", "ochre", "grey"];
const STAGES = ["Paperwork", "In Edit", "Retouching", "Need to Bill", "Shipped"];
const FINISHED_STAGES = ["Need to Bill", "Shipped"];
// One line from first paperwork to money in. Used by the Status column.
const LINE = [...STAGES, "Invoiced", "Paid"];
// Sections of the Jobs tab, in order
const PHASES = [
  ["coming", "Coming up"], ["post", "In post"], ["tobill", "To bill"],
  ["waiting", "Waiting on money"], ["crew", "Crew to pay"], ["done", "Done"],
];

const clientOf = (j) => db.clients.find((c) => c.id === j.client_id);
const jobById = (id) => db.jobs.find((j) => j.id === id);
const peopleOf = (j) => db.people.filter((p) => p.job_id === j.id);
const clientJobs = (c) => db.jobs.filter((j) => j.client_id === c.id);

// Computed at read time, never stored
const crewCost = (j) => peopleOf(j).filter((p) => p.is_crew).reduce((s, p) => s + (+p.agreed_rate || 0), 0);
const amount = (j) => j.final_invoice ?? j.budget ?? null;
// Owed: what's billed minus what's come in so far (deposits, part payments)
const outstanding = (j) => (j.invoice_out && !j.paid ? Math.max(0, (amount(j) ?? 0) - (j.amount_received ?? 0)) : 0);
const billed = (j) => (j.invoice_out ? amount(j) ?? 0 : 0);
const age = (j) => {
  if (!(outstanding(j) > 0) || !j.invoice_date) return null;
  return Math.floor((startOfToday() - parseDate(j.invoice_date)) / 864e5);
};
const crewOwed = (j) => (j.crew_paid ? 0 : crewCost(j));

function phase(j) {
  if (j.paid) return crewOwed(j) > 0 ? "crew" : "done";
  if (j.invoice_out) return "waiting";
  if (j.finished || FINISHED_STAGES.includes(j.stage)) return "tobill";
  if (!j.shoot_date || j.shoot_date >= todayStr()) return "coming";
  return "post";
}

const statusOf = (j) => (j.paid ? "Paid" : j.invoice_out ? "Invoiced" : j.stage);

// Fields to set when a job is moved to a point on the line. Moving back clears later steps.
function lineFields(target, j) {
  if (STAGES.includes(target)) {
    return { stage: target, finished: FINISHED_STAGES.includes(target) ? 1 : 0, invoice_out: 0, paid: 0, paid_source: null };
  }
  const invoiced = {
    stage: FINISHED_STAGES.includes(j.stage) ? j.stage : "Shipped",
    finished: 1, invoice_out: 1, invoice_date: j.invoice_date || todayStr(),
  };
  return target === "Invoiced" ? { ...invoiced, paid: 0, paid_source: null } : { ...invoiced, paid: 1, paid_source: "hand" };
}

// The job's to-do list. Ticking an item sets "on", unticking sets "off".
function todoItems(j) {
  const items = [
    { key: "finished", label: "Wrapped", short: "Wrapped", done: !!j.finished || FINISHED_STAGES.includes(j.stage),
      on: { finished: 1, stage: FINISHED_STAGES.includes(j.stage) ? j.stage : "Need to Bill" },
      off: { finished: 0, stage: FINISHED_STAGES.includes(j.stage) ? "In Edit" : j.stage } },
    { key: "invoice_out", label: "Invoice sent", short: "Invoice sent", done: !!j.invoice_out,
      on: { finished: 1, invoice_out: 1, invoice_date: j.invoice_date || todayStr() }, off: { invoice_out: 0 } },
    { key: "paid", label: "Paid", short: "Paid", done: !!j.paid,
      on: { finished: 1, invoice_out: 1, invoice_date: j.invoice_date || todayStr(), paid: 1, paid_source: "hand" },
      off: { paid: 0, paid_source: null } },
  ];
  const cc = crewCost(j);
  if (cc > 0) items.push({ key: "crew_paid", label: "Pay crew", short: "Pay crew", done: !!j.crew_paid, amount: cc, on: { crew_paid: 1 }, off: { crew_paid: 0 } });
  return items;
}
const nextStep = (j) => (phase(j) === "coming" ? null : todoItems(j).find((t) => !t.done) || null);

// ---------- Helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (n == null || n === "" ? "" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n));
const parseDate = (s) => new Date(s + "T00:00:00");
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayStr = () => ymd(startOfToday());
const addDays = (n) => { const d = startOfToday(); d.setDate(d.getDate() + n); return ymd(d); };
function fmtDate(s, withDay = false) {
  if (!s) return "";
  const d = parseDate(s);
  const opts = { month: "short", day: "numeric" };
  if (withDay) opts.weekday = "short";
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-US", opts);
}
// Small Est / Inv links after the job name
const docLinks = (j) => [["Est", j.estimate_link, "Estimate"], ["Inv", j.invoice_link, "Invoice"]]
  .filter(([, u]) => u).map(([t, u, title]) => ` <a class="doc" href="${esc(u)}" target="_blank" rel="noopener" title="${title} ${num(j)}">${t}</a>`).join("");
// Job number with any letters after it, e.g. 744B
const num = (j) => `${j.job_number}${j.job_suffix || ""}`;
// Number and client, for to-do items
const jobClient = (j) => `${num(j)} ${esc(clientOf(j)?.name ?? j.slug ?? "")}`;
const jobName = (j) => `${num(j)}${j.slug ? " " + esc(j.slug) : ""}`;
const box = (on, attrs, extra = "") =>
  `<span class="box ${on ? "on" : ""} ${extra}" role="checkbox" tabindex="0" aria-checked="${!!on}" ${attrs}></span>`;

let undoFn = null;
function showMsg(text, isErr = false, undo = null) {
  const m = $("#msg");
  undoFn = undo;
  m.innerHTML = esc(text) + (undo ? ` <button class="plain" data-undo>Undo</button>` : "");
  m.className = "msg" + (isErr ? " err" : "");
  m.hidden = !text;
  clearTimeout(showMsg.t);
  if (text && !isErr) showMsg.t = setTimeout(() => { m.hidden = true; undoFn = null; }, undo ? 8000 : 2500);
}
$("#msg").addEventListener("click", (e) => {
  if (e.target.closest("[data-undo]") && undoFn) { const f = undoFn; showMsg(""); f(); }
});

// ---------- API ----------
async function api(method, path, body) {
  const res = await fetch("/api" + path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ? `Couldn't save: ${data.error}` : `Couldn't save (${res.status})`);
  return data;
}

let lastLoad = 0;
async function load({ quiet = false } = {}) {
  try {
    const data = await api("GET", "/data");
    db.jobs = data.jobs; db.clients = data.clients; db.people = data.people; db.notes = data.notes || []; db.leads = data.leads || []; db.sample = data.sample || {};
    lastLoad = Date.now();
    render();
  } catch (e) {
    if (!quiet) showMsg("Couldn't load data. Is the local server running?", true);
  }
}

// Pick up changes made on another device: refetch when you come back to the app,
// and every 2 minutes while it is open. Skipped while you are typing, dragging or in a menu.
async function refresh() {
  if (document.hidden || Date.now() - lastLoad < 15000) return;
  const a = document.activeElement;
  if (menuEl || resizing || document.querySelector(".dragged") || a?.matches("input, textarea, select")) return;
  const y = scrollY;
  await load({ quiet: true });
  scrollTo(0, y);
}
document.addEventListener("visibilitychange", refresh);
window.addEventListener("focus", refresh);
setInterval(refresh, 120000);

const ENDPOINT = { job: "jobs", client: "clients", person: "people", lead: "leads" };
const RESULT = { job: "job", client: "client", person: "person", lead: "lead" };

// Optimistic save: apply locally, send, then take the server's row. On failure show
// the error line and reload so the screen matches the database again.
// Soft saves (typing in Edit mode) leave the form alone so focus isn't lost.
async function save(kind, row, fields, { soft = false } = {}) {
  Object.assign(row, fields);
  soft ? renderStrip() : render();
  try {
    const data = await api("PATCH", `/${ENDPOINT[kind]}/${row.id}`, fields);
    const fresh = data[RESULT[kind]];
    // Keep any blank link pairs still being typed
    if (kind === "job" && soft && row.creative_links?.length > fresh.creative_links.length) delete fresh.creative_links;
    Object.assign(row, fresh);
    soft ? renderStrip() : render();
  } catch (e) {
    showMsg(e.message, true);
    await load();
  }
}

// A one-click step on a job, with Undo
function step(j, fields, label) {
  const prev = Object.fromEntries(Object.keys(fields).map((k) => [k, j[k] ?? null]));
  save("job", j, fields);
  showMsg(label, false, () => save("job", j, prev));
}

// ---------- State ----------
const ui = { q: "", sort: { key: "job_number", dir: -1 }, editing: false, calMonth: null, selected: null, showDone: false, showClosedLeads: false, showCold: false, clientSort: { key: "c_name", dir: 1 } };

// ---------- Top strip ----------
function renderStrip() {
  const J = db.jobs;
  const sum = (arr, f) => arr.reduce((s, j) => s + (f(j) || 0), 0);
  const receivables = sum(J, outstanding);
  const overdue = sum(J.filter((j) => age(j) > 30), outstanding);
  const needToBill = sum(J.filter((j) => phase(j) === "tobill"), (j) => j.budget);
  const active = J.filter((j) => !j.finished).length;
  const owedCrew = sum(J, crewOwed);
  const stat = (n, l, cls = "") => `<div class="stat"><div class="n ${cls}">${n}</div><div class="l">${l}</div></div>`;
  $("#strip").innerHTML =
    stat(money(receivables), "Receivables", receivables > 0 ? "green" : "") +
    stat(money(overdue), "Overdue", overdue > 0 ? "red" : "") +
    stat(money(needToBill), "Need to Bill", needToBill > 0 ? "ochre" : "") +
    stat(active, "Active Jobs") +
    stat(money(owedCrew), "Owed to Crew", owedCrew > 0 ? "red" : "");
  renderAging();
}

// A/R aging: what's owed, split by how late it is (invoices are Net 30)
const AGING = [
  ["Not due", -Infinity, 0, "ok"], ["1–30", 1, 30, "late1"], ["31–60", 31, 60, "late2"],
  ["61–90", 61, 90, "late3"], ["90+", 91, Infinity, "late4"],
];
function renderAging() {
  const open = db.jobs.filter((j) => outstanding(j) > 0);
  const total = open.reduce((s, j) => s + outstanding(j), 0);
  if (!total) { $("#aging").innerHTML = ""; return; }
  const buckets = AGING.map(([label, lo, hi, cls]) => {
    const js = open.filter((j) => { const d = (age(j) ?? 0) - 30; return d >= lo && d <= hi; });
    return { label, cls, js, sum: js.reduce((s, j) => s + outstanding(j), 0) };
  }).filter((b) => b.sum > 0);
  const tip = (b) => esc(b.js.map((j) => `${num(j)} ${clientOf(j)?.name ?? ""}: ${money(outstanding(j))}`).join("\n"));
  $("#aging").innerHTML =
    `<div class="bar">${buckets.map((b) => `<span class="${b.cls}" style="flex:${b.sum}" title="${tip(b)}"></span>`).join("")}</div>
     <div class="keys">${buckets.map((b) => `<span title="${tip(b)}"><span class="kl"><i class="${b.cls}"></i>${b.label}</span><b>${money(b.sum)}</b></span>`).join("")}</div>`;
}

// ---------- Jobs table (Jobs tab and client page) ----------
function statusCell(j) {
  const s = statusOf(j), a = age(j);
  const cls = s === "Paid" ? "green" : s === "Invoiced" && a > 30 ? "red" : s === "Need to Bill" ? "ochre" : "";
  const label = s === "Invoiced" && a != null ? `Invoiced · ${a}d` : s;
  return `<span class="status ${cls}" role="button" tabindex="0" data-act="status" data-id="${j.id}">${label}</span>`;
}

const JOB_COLS = [
  { key: "job_number", label: "Job #", w: "64px", sort: (j) => String(j.job_number).padStart(6, "0") + (j.job_suffix || ""), cell: (j) => `<a href="#/job/${j.id}">${num(j)}</a>` },
  { key: "client", label: "Client", w: "21%", sort: (j) => clientOf(j)?.name ?? "", cell: (j) => { const c = clientOf(j); return c ? `<a href="#/client/${c.id}" class="quiet">${esc(c.name)}</a>` : ""; } },
  { key: "slug", label: "Job", w: "25%", sort: (j) => j.slug ?? "", cell: (j) => `${esc(j.slug)}${j.travel ? `<span class="travel" title="Travel job">✈︎</span>` : ""}${docLinks(j)}` },
  { key: "shoot_date", label: "Date", w: "76px", sort: (j) => j.shoot_date ?? "", cell: (j) => fmtDate(j.shoot_date) },
  { key: "status", label: "Status", w: "128px", sort: (j) => LINE.indexOf(statusOf(j)), cell: statusCell },
  { key: "next", label: "Progress", w: "128px", sort: (j) => (nextStep(j) ? todoItems(j).indexOf(nextStep(j)) : 9),
    cell: (j) => { const n = nextStep(j); return n ? `<span class="next" role="button" tabindex="0" data-act="next" data-id="${j.id}">${box(false, 'tabindex="-1" aria-hidden="true"')}${n.short}</span>` : ""; } },
  { key: "amount", label: "Budget", w: "86px", cls: "r", sort: (j) => amount(j) ?? -1,
    cell: (j) => `<span class="${j.paid ? "green" : j.final_invoice == null ? "ochre" : ""}">${money(amount(j))}</span>` },
  { key: "owed", label: "Owed", w: "86px", cls: "r", sort: outstanding, cell: (j) => { const o = outstanding(j); return o ? `<span class="${age(j) > 30 ? "red" : ""}" ${j.amount_received ? `title="${money(j.amount_received)} received of ${money(amount(j))}"` : ""}>${money(o)}</span>` : ""; } },
  { key: "crew", label: "Crew", w: "80px", cls: "r", sort: crewOwed, cell: (j) => { const cc = crewCost(j); return !cc ? "" : j.crew_paid ? `<span class="muted">Paid</span>` : `<span class="${phase(j) === "coming" ? "muted" : "red"}">${money(cc)}</span>`; } },
];

function sortJobs(list) {
  const { key, dir } = ui.sort;
  const col = JOB_COLS.find((c) => c.key === key) || JOB_COLS[0];
  return [...list].sort((a, b) => {
    const x = col.sort(a), y = col.sort(b);
    return (x > y ? 1 : x < y ? -1 : b.job_number - a.job_number) * dir;
  });
}

// Column widths you've dragged, saved in this browser
const colW = JSON.parse(localStorage.getItem("colW") || "{}");
let resizing = null;
document.addEventListener("pointerdown", (e) => {
  const g = e.target.closest("[data-grip]");
  if (!g) return;
  e.preventDefault();
  const th = g.parentElement;
  resizing = { key: g.dataset.grip, x: e.clientX, w: th.getBoundingClientRect().width };
  document.body.classList.add("resizing");
});
document.addEventListener("pointermove", (e) => {
  if (!resizing) return;
  const w = Math.round(Math.min(700, Math.max(50, resizing.w + e.clientX - resizing.x)));
  colW[resizing.key] = w;
  document.querySelectorAll(`col[data-col="${resizing.key}"]`).forEach((c) => (c.style.width = w + "px"));
});
document.addEventListener("pointerup", () => {
  if (!resizing) return;
  localStorage.setItem("colW", JSON.stringify(colW));
  document.body.classList.remove("resizing");
  setTimeout(() => (resizing = null), 0); // let the click that ends a drag skip sorting
});
document.addEventListener("dblclick", (e) => {
  const g = e.target.closest("[data-grip]");
  if (!g) return;
  delete colW[g.dataset.grip];
  localStorage.setItem("colW", JSON.stringify(colW));
  render();
});

function jobsTable(list, { drag = false } = {}) {
  const { key, dir } = ui.sort;
  const cols = JOB_COLS.map((c) => `<col data-col="${c.key}" style="width:${colW[c.key] ? colW[c.key] + "px" : c.w}">`).join("");
  const th = JOB_COLS.map((c) =>
    `<th class="${c.cls || ""}" data-sort="${c.key}">${c.label}${c.key === key ? `<span class="dir">${dir < 0 ? "▼" : "▲"}</span>` : ""}<span class="grip" data-grip="${c.key}" title="Drag to resize · double-click to reset"></span></th>`).join("");
  const body = sortJobs(list).map((j) =>
    `<tr data-row="${j.id}" ${drag ? 'draggable="true"' : ""} class="${j.urgent ? "urgent" : ""} ${ui.selected === j.id ? "sel" : ""}">${JOB_COLS.map((c) => `<td class="${c.cls || ""}">${c.cell(j)}</td>`).join("")}</tr>`).join("");
  return `<div class="tbl"><table class="jobs"><colgroup>${cols}</colgroup><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---------- Jobs tab ----------
function searchJobs() {
  const q = ui.q.trim().toLowerCase();
  if (!q) return db.jobs;
  return db.jobs.filter((j) => [num(j), clientOf(j)?.name, j.slug, j.contact, j.notes].some((v) => String(v ?? "").toLowerCase().includes(q)));
}

function groupsHtml() {
  const list = searchJobs();
  const searching = !!ui.q.trim();
  let shown = 0;
  // Empty sections are rendered hidden so they can appear as drop targets while dragging
  const html = PHASES.map(([k, label]) => {
    const js = list.filter((j) => phase(j) === k);
    shown += js.length;
    const collapsed = k === "done" && !ui.showDone && !searching;
    const total = js.reduce((s, j) => s + (amount(j) || 0), 0);
    const title = k === "done" ? `<a href="#" data-act="toggle-done">${label} <span class="caret">${collapsed ? "▸" : "▾"}</span></a>` : label;
    return `<section class="group ${js.length ? "" : "empty"}" data-phase="${k}"><h2 class="group-h">${title}<span class="count">— ${js.length}${total ? " · " + money(total) : ""}</span></h2>${collapsed || !js.length ? "" : jobsTable(js, { drag: true })}</section>`;
  }).join("");
  return shown ? html : html + `<p class="muted">No jobs match.</p>`;
}

// Fields that put a job in a section when it's dropped there
function phaseFields(target, j) {
  const production = !FINISHED_STAGES.includes(j.stage);
  const unpaid = { invoice_out: 0, paid: 0, paid_source: null };
  switch (target) {
    case "coming": return { ...unpaid, finished: 0, stage: production ? j.stage : "Paperwork" };
    case "post": return { ...unpaid, finished: 0, stage: production ? j.stage : "In Edit" };
    case "tobill": return { ...unpaid, finished: 1, stage: production ? "Need to Bill" : j.stage };
    case "waiting": return lineFields("Invoiced", j);
    case "crew": return { ...lineFields("Paid", j), crew_paid: 0 };
    case "done": return { ...lineFields("Paid", j), crew_paid: crewCost(j) > 0 ? 1 : j.crew_paid };
  }
}

function dropJob(j, target) {
  if (phase(j) === target) return;
  if (target === "crew" && !crewCost(j)) return showMsg(`${num(j)} has no crew to pay`, true);
  const label = PHASES.find(([k]) => k === target)[1];
  step(j, phaseFields(target, j), `${num(j)} moved to ${label}`);
  // Coming up and In post are split by shoot date, so a drop can land in the other one
  const landed = phase(j);
  if (landed !== target && (target === "coming" || target === "post")) {
    const where = PHASES.find(([k]) => k === landed)[1];
    showMsg(`${num(j)} moved to ${where}: its shoot date ${landed === "post" ? "has passed" : "is still ahead"}`, false, undoFn);
  }
}

function viewJobs() {
  document.title = "Jobs";
  const sel = ui.selected && jobById(ui.selected);
  const closed = !sel && localStorage.getItem("sideClosed") === "1"; // a selected job always shows its panel
  return `<div class="with-side ${closed ? "side-closed" : ""}">
    <div class="main-col">
      <div class="head"><h1>Jobs</h1><div class="actions">
        <input type="search" id="q" placeholder="Search" value="${esc(ui.q)}" aria-label="Search jobs">
        <button data-act="new">New Job</button></div></div>
      <div id="groups">${groupsHtml()}</div>
    </div>
    <aside class="side ${sel ? "sheet" : ""}">${sel ? jobPanel(sel) : closed
      ? `<button class="side-tab" data-act="toggle-side" title="Show to-do">‹ To do</button>`
      : todoSidebar()}</aside>
  </div>`;
}

// What needs doing across every job
function todoSidebar() {
  const today = todayStr(), week = addDays(7);
  const item = (j, stepKey, right = "", rightCls = "") =>
    `<li>${box(false, `data-act="todo-key" data-id="${j.id}" data-key="${stepKey}" aria-label="Done"`)}<a href="#" data-act="select" data-id="${j.id}">${jobClient(j)}</a><span class="amt ${rightCls}">${right}</span></li>`;
  const listOf = (title, rows) => (rows.length ? `<div class="side-sec"><h2>${title}</h2><ul class="todo">${rows.join("")}</ul></div>` : "");

  const thisWeek = [];
  for (const j of db.jobs) {
    if (j.shoot_date && j.shoot_date >= today && j.shoot_date <= week) thisWeek.push([j.shoot_date, `<li><span class="when">${fmtDate(j.shoot_date, true)}</span><a href="#" data-act="select" data-id="${j.id}">${jobName(j)}</a></li>`]);
    if (j.retouch_due_date && j.retouch_due_date <= week && !j.finished) thisWeek.push([j.retouch_due_date, `<li><span class="when ochre">${fmtDate(j.retouch_due_date, true)}</span><a href="#" data-act="select" data-id="${j.id}" class="ochre">${num(j)} retouch due</a></li>`]);
  }
  thisWeek.sort((a, b) => a[0].localeCompare(b[0]));

  const byNum = (a, b) => b.job_number - a.job_number;
  const chase = db.jobs.filter((j) => age(j) > 30).sort((a, b) => age(b) - age(a)).map((j) => item(j, "paid", `${age(j)}d`, "red"));
  const payCrew = db.jobs.filter((j) => crewOwed(j) > 0 && (j.finished || j.shoot_date < today)).sort(byNum).map((j) => item(j, "crew_paid", money(crewOwed(j)), "red"));

  const html = (thisWeek.length ? `<div class="side-sec"><h2>This week</h2><ul class="todo plain">${thisWeek.map((x) => x[1]).join("")}</ul></div>` : "")
    + (db.leads.some(leadDue) ? `<div class="side-sec"><h2><a href="#/leads" class="quiet">Follow up leads</a></h2><ul class="todo plain">${db.leads.filter(leadDue).sort((p, q) => p.follow_up.localeCompare(q.follow_up)).map((l) => `<li><a href="#/leads">${esc(l.name || l.company || "Lead")}</a><span class="amt muted">${esc(l.name && l.company ? l.company : "")}</span></li>`).join("")}</ul></div>` : "")
    + listOf("Chase payment", chase) + listOf("Pay crew", payCrew);
  const notes = db.notes.map((n) => `<li>${box(false, `data-act="note-done" data-id="${n.id}" aria-label="Done"`)}<span class="note-text">${esc(n.text)}</span></li>`).join("");
  return `<h2 class="side-title">To do<button class="plain side-hide" data-act="toggle-side" title="Hide to-do" aria-label="Hide to-do">›</button></h2>
    <div class="side-sec notes"><ul class="todo">${notes}</ul>
      <input id="note-new" class="note-new" placeholder="Add a to-do…" autocomplete="off" aria-label="Add a to-do"></div>${html}`;
}

function todoList(j) {
  return `<ul class="todo">${todoItems(j).map((t) =>
    `<li class="${t.done ? "done" : ""}">${box(t.done, `data-act="todo-key" data-id="${j.id}" data-key="${t.key}" aria-label="${t.label}"`, t.key === "paid" ? "paid" : "")}<span>${t.label}</span>${t.amount ? `<span class="amt ${t.done ? "muted" : "red"}">${money(t.amount)}</span>` : ""}</li>`
  ).join("")}${j.travel && FIELD_NOTES_URL ? `<li class="fn"><button class="plain" data-act="fieldnotes" data-id="${j.id}">Copy Field Notes link</button></li>` : ""}</ul>`;
}

const kv = (rows) => {
  const r = rows.filter(([, v]) => v);
  return r.length ? `<div class="kv">${r.map(([k, v]) => `<span class="k">${k}</span><span>${v}</span>`).join("")}</div>` : "";
};

// A job opened beside the table
function jobPanel(j) {
  const c = clientOf(j);
  const times = [j.call_time, j.wrap_time].filter(Boolean).join("–");
  const ppl = peopleOf(j);
  const links = [...(j.estimate_link ? [{ label: "Estimate", url: j.estimate_link }] : []), ...(j.invoice_link ? [{ label: "Invoice", url: j.invoice_link }] : []), ...(j.creative_links || []).filter((l) => l.url)];
  const o = outstanding(j), a = age(j);
  return `
    <div class="panel-title"><a href="#/job/${j.id}" class="num">${num(j)}</a><span>${esc(j.slug)}</span>
      <button class="plain close" data-act="close" aria-label="Close">×</button></div>
    <div class="panel-sub">${c ? `<a href="#/client/${c.id}" class="quiet">${esc(c.name)}</a>` : ""} · ${statusCell(j)}</div>
    <div class="side-sec"><h2>To do</h2>${todoList(j)}</div>
    ${kv([["Date", fmtDate(j.shoot_date, true)], ["Time", times], ["Venue", esc(j.venue)], ["City", esc(j.city)], ["Contact", esc(j.contact)]]) ? `<div class="side-sec"><h2>Shoot</h2>${kv([["Date", fmtDate(j.shoot_date, true)], ["Time", times], ["Venue", esc(j.venue)], ["City", esc(j.city)], ["Contact", esc(j.contact)]])}</div>` : ""}
    <div class="side-sec"><h2>Money</h2>${kv([
      ["Budget", amount(j) != null ? `<span class="${j.paid ? "green" : j.final_invoice == null ? "ochre" : ""}">${money(amount(j))}</span>${j.final_invoice == null ? ' <span class="muted">budget</span>' : ""}` : ""],
      ["Received", j.amount_received && !j.paid ? `<span class="green">${money(j.amount_received)}</span>` : ""],
      ["Owed", o ? `<span class="${a > 30 ? "red" : ""}">${money(o)}${a != null ? ` · ${a} days` : ""}</span>` : ""],
      ["Crew", crewCost(j) ? `<span class="${j.crew_paid ? "muted" : "red"}">${money(crewCost(j))}${j.crew_paid ? " paid" : ""}</span>` : ""],
    ]) || '<span class="muted">No amounts yet</span>'}</div>
    ${ppl.length ? `<div class="side-sec"><h2>People</h2><ul class="todo plain">${ppl.map((p) => `<li><span>${esc(p.name)}</span><span class="muted">${esc(p.role)}</span></li>`).join("")}</ul></div>` : ""}
    ${links.length ? `<div class="side-sec"><h2>Links</h2><ul class="todo plain">${links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label || "Link")}</a></li>`).join("")}</ul></div>` : ""}
    <div class="side-sec"><a href="#/job/${j.id}">Open job</a></div>`;
}

// ---------- Job page ----------
const JOB_FIELDS = {
  Job: [
    ["job_number", "Job #", "jobno"], ["client_id", "Client", "client"], ["slug", "Slug"], ["contact", "Contact"],
    ["retouch_due_date", "Retouch due", "date"], ["notes", "Notes", "textarea", "full"],
  ],
  Shoot: [
    ["shoot_date", "Shoot date", "date"], ["venue", "Venue"], ["call_time", "Call", "time"], ["address", "Address"],
    ["wrap_time", "Wrap", "time"], ["city", "City"], ["coord", "Coordinates"], ["access_notes", "Access", "textarea", "full"],
  ],
  Money: [
    ["budget", "Budget", "money"], ["estimate_link", "Estimate", "url"], ["final_invoice", "Final invoice", "money"],
    ["invoice_link", "Invoice", "url"], ["invoice_date", "Invoice date", "date"],
    ["amount_received", "Received so far", "money"],
  ],
};

function readValue(j, [key, , type]) {
  const v = j[key];
  if (type === "jobno") return num(j);
  if (type === "client") { const c = clientOf(j); return c ? `<a href="#/client/${c.id}">${esc(c.name)}</a>` : ""; }
  if (type === "money") return key === "budget" && !j.invoice_out ? `<span class="ochre">${money(v)}</span>` : key === "final_invoice" && j.paid ? `<span class="green">${money(v)}</span>` : money(v);
  if (type === "date") return key === "retouch_due_date" && v ? `<span class="ochre">${fmtDate(v)}</span>` : fmtDate(v);
  if (type === "url") return v ? `<a href="${esc(v)}" target="_blank" rel="noopener">Open</a>` : "";
  return esc(v);
}

function editInput(row, [key, label, type], kind) {
  const v = type === "jobno" ? num(row) : row[key] ?? "";
  const a = `data-kind="${kind}" data-id="${row.id}" data-field="${key}" aria-label="${label}"`;
  if (type === "client") return `<select ${a}><option value=""></option>${db.clients.map((c) => `<option value="${c.id}" ${c.id === row.client_id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`;
  if (type === "status") return `<select ${a}>${CLIENT_STATUSES.map((s) => `<option value="${s}" ${s === v ? "selected" : ""}>${statusLabel(s)}</option>`).join("")}</select>`;
  if (type === "textarea") return `<textarea ${a}>${esc(v)}</textarea>`;
  const t = { date: "date", time: "time", money: "number", int: "number", url: "url" }[type] || "text";
  return `<input type="${t}" ${t === "number" ? 'step="any"' : ""} ${a} value="${esc(v)}">`;
}

const fieldList = (row, defs, kind, read) => `<div class="fields">${defs.map((d) =>
  `<div class="field ${d[3] || ""}"><span class="k">${d[1]}</span><span class="v">${ui.editing ? editInput(row, d, kind) : read(row, d)}</span></div>`
).join("")}</div>`;

function viewJob(id) {
  const j = jobById(id);
  if (!j) return `<p>No such job.</p>`;
  const c = clientOf(j);
  document.title = `${num(j)} ${j.slug ?? ""}`;
  const ppl = peopleOf(j);
  const pc = (p, f, type = "text") => ui.editing
    ? `<input type="${type}" ${type === "number" ? 'step="any"' : ""} data-kind="person" data-id="${p.id}" data-field="${f}" value="${esc(p[f] ?? "")}" aria-label="${f}">`
    : type === "number" ? money(p[f]) : esc(p[f]);
  const peopleRows = ppl.map((p) => `<tr>
      <td>${pc(p, "name")}</td><td>${pc(p, "role")}</td><td>${pc(p, "company")}</td><td>${pc(p, "phone")}</td><td>${pc(p, "email")}</td>
      <td class="c">${box(p.is_crew, `data-act="crew" data-id="${p.id}" aria-label="Crew"`)}</td>
      <td class="r ${p.is_crew && !j.crew_paid && !ui.editing ? "red" : ""}">${pc(p, "agreed_rate", "number")}</td>
      <td class="r">${pc(p, "billed_rate", "number")}</td>
      <td class="note">${pc(p, "note")}</td>
      ${ui.editing ? `<td><button class="plain" data-act="rm-person" data-id="${p.id}" aria-label="Remove">×</button></td>` : ""}
    </tr>`).join("");
  const crew = ppl.filter((p) => p.is_crew);
  const peopleTotal = crew.length ? `<tr class="total"><td>Crew</td><td></td><td></td><td></td><td></td><td></td>
      <td class="r">${money(crewCost(j))}</td><td class="r">${money(crew.reduce((s, p) => s + (+p.billed_rate || 0), 0))}</td><td></td>${ui.editing ? "<td></td>" : ""}</tr>` : "";

  const links = j.creative_links || [];
  const linksHtml = ui.editing
    ? `<div class="tbl"><table><thead><tr><th>Label</th><th>URL</th><th></th></tr></thead><tbody>${links.map((l, i) => `<tr>
        <td style="width:220px"><input data-kind="link" data-id="${i}" data-field="label" value="${esc(l.label)}" aria-label="Label"></td>
        <td><input type="url" data-kind="link" data-id="${i}" data-field="url" value="${esc(l.url)}" aria-label="URL"></td>
        <td style="width:30px"><button class="plain" data-act="rm-link" data-id="${i}" aria-label="Remove">×</button></td></tr>`).join("")}</tbody></table></div>
       <div class="add-row"><button class="plain" data-act="add-link">Add link</button></div>`
    : links.length ? `<div class="tbl"><table><tbody>${links.map((l) => `<tr><td style="width:220px">${esc(l.label)}</td><td><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.url)}</a></td></tr>`).join("")}</tbody></table></div>` : "";

  const o = outstanding(j), a = age(j);
  return `
    <div class="head">
      <h1><span class="num">${num(j)}</span>${c ? esc(c.name) + " · " : ""}${esc(j.slug)}</h1>
      <div class="actions">
        <button data-act="dup">Duplicate</button>
        <button data-act="delete">Delete</button>
        <button data-act="edit">${ui.editing ? "Done" : "Edit"}</button>
      </div>
    </div>
    <div class="with-side">
      <div class="main-col">
        ${Object.entries(JOB_FIELDS).map(([name, defs], i) => `
          <section class="part ${i === 0 ? "first" : ""}"><h2>${name}</h2>${fieldList(j, defs, "job", readValue)}
          ${name === "Money" ? `<div class="fields">
            <div class="field"><span class="k">Crew cost</span><span class="v ${crewOwed(j) ? "red" : ""}">${money(crewCost(j))}</span></div>
            <div class="field"><span class="k">Outstanding</span><span class="v ${a > 30 ? "red" : ""}">${o ? money(o) : ""}</span></div>
            <div class="field"><span class="k">Age</span><span class="v ${a > 30 ? "red" : ""}">${a == null ? "" : a + " days"}</span></div>
          </div>` : ""}</section>`).join("")}
        <section class="part"><h2>People</h2>
          <div class="tbl"><table><thead><tr><th>Name</th><th>Role</th><th>Company</th><th>Phone</th><th>Email</th><th class="c">Crew</th><th class="r">Agreed</th><th class="r">Billed</th><th>Note</th>${ui.editing ? "<th></th>" : ""}</tr></thead>
          <tbody>${peopleRows}${peopleTotal}</tbody></table></div>
          ${ui.editing ? `<div class="add-row"><button class="plain" data-act="add-person">Add person</button></div>` : ""}
        </section>
        <section class="part"><h2>Creative links</h2>${linksHtml}</section>
      </div>
      <aside class="side">
        <div class="side-sec"><h2>To do</h2>${todoList(j)}</div>
        <div class="side-sec"><h2>Stage</h2><ul class="stages">${STAGES.map((s) =>
          `<li class="${s === j.stage ? "on" : ""}" role="button" tabindex="0" data-act="setstage" data-id="${j.id}" data-stage="${s}">${s}</li>`).join("")}</ul></div>
        <div class="side-sec"><ul class="todo">
          <li>${box(j.urgent, `data-act="flag" data-field="urgent" data-id="${j.id}" aria-label="Urgent"`)}<span>Urgent</span></li>
          <li>${box(j.travel, `data-act="flag" data-field="travel" data-id="${j.id}" aria-label="Travel"`)}<span>Travel</span></li>
        </ul></div>
      </aside>
    </div>`;
}

// ---------- Clients ----------
// [width key, label, default width, class]. Widths share the saved colW store with the Jobs table.
const CLIENT_COLS = [
  ["c_name", "Client", "22%"], ["c_contact", "Contact", "16%"], ["c_status", "Status", "84px"],
  ["c_jobs", "Jobs", "56px", "r"], ["c_billed", "Total Billed", "108px", "r"], ["c_out", "Outstanding", "108px", "r"], ["c_last", "Last Job", "auto"],
];
function viewClients() {
  document.title = "Clients";
  const stats = db.clients.map((c) => {
    const js = clientJobs(c);
    return { c, js, last: js.reduce((m, j) => (j.job_number > (m?.job_number ?? 0) ? j : m), null),
      out: js.reduce((s, j) => s + outstanding(j), 0), billed: js.reduce((s, j) => s + billed(j), 0), late: js.some((j) => age(j) > 30) };
  });
  const SORT = { c_name: (r) => r.c.name.toLowerCase(), c_contact: (r) => (r.c.contact_name || "").toLowerCase(), c_status: (r) => CLIENT_STATUSES.indexOf(r.c.status),
    c_jobs: (r) => r.js.length, c_billed: (r) => r.billed, c_out: (r) => r.out, c_last: (r) => r.last?.job_number ?? 0 };
  const { key: sk, dir: sd } = ui.clientSort, f = SORT[sk] || SORT.c_name;
  stats.sort((p, q) => { const x = f(p), y = f(q); return (x > y ? 1 : x < y ? -1 : p.c.name.localeCompare(q.c.name)) * sd; });
  const rows = stats.map(({ c, js, last, out, billed: tb, late }) => {
    return `<tr><td><a href="#/client/${c.id}">${esc(c.name)}</a></td><td>${esc(c.contact_name)}</td><td>${clientStatusCell(c)}</td>
      <td class="r c-jobs">${js.length}<span class="phone-only"> job${js.length === 1 ? "" : "s"}</span></td><td class="r c-billed">${money(tb)}</td>
      <td class="r c-out ${late ? "red" : ""}">${out ? money(out) : ""}</td>
      <td>${last ? `<a href="#/job/${last.id}">${num(last)}</a> ${esc(last.slug)}` : ""}</td></tr>`;
  }).join("");
  return `<div class="head"><h1>Clients</h1><div class="actions">
      <select class="phone-only csort" aria-label="Sort clients">${[["c_name","A–Z"],["c_last","Recent job"],["c_out","Owed"],["c_billed","Billed"],["c_jobs","Most jobs"]].map(([k,t]) => `<option value="${k}" ${k === ui.clientSort.key ? "selected" : ""}>${t}</option>`).join("")}</select>
      <button data-act="new-client">New Client</button></div></div>
    <div class="tbl"><table class="jobs clients"><colgroup>${CLIENT_COLS.map(([k, , w]) => `<col data-col="${k}" style="width:${colW[k] ? colW[k] + "px" : w}">`).join("")}</colgroup>
    <thead><tr>${CLIENT_COLS.map(([k, label, , cls]) => `<th class="${cls || ""}" data-csort="${k}">${label}${k === ui.clientSort.key ? `<span class="dir">${ui.clientSort.dir < 0 ? "▼" : "▲"}</span>` : ""}<span class="grip" data-grip="${k}" title="Drag to resize · double-click to reset"></span></th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

const CLIENT_FIELDS = [
  ["name", "Client"], ["status", "Status", "status"], ["contact_name", "Contact"], ["client_since", "Client since", "date"],
  ["email", "Email"], ["phone", "Phone"], ["address", "Address", "", "full"], ["notes", "Notes", "textarea", "full"],
];

function viewClient(id) {
  const c = db.clients.find((x) => x.id === id);
  if (!c) return `<p>No such client.</p>`;
  document.title = c.name;
  const js = clientJobs(c);
  const read = (r, [k, , t]) => (t === "date" ? fmtDate(r[k]) : k === "email" && r[k] ? `<a href="mailto:${esc(r[k])}">${esc(r[k])}</a>` : esc(r[k]));
  return `
    <div class="head"><h1>${esc(c.name)}</h1><div class="actions"><button data-act="new" data-client="${c.id}">New Job</button><button data-act="edit">${ui.editing ? "Done" : "Edit"}</button></div></div>
    <section class="part first">${fieldList(c, CLIENT_FIELDS, "client", read)}</section>
    <section class="part"><h2>Jobs</h2>${js.length ? jobsTable(js) : ""}</section>`;
}

// ---------- Calendar ----------
function viewCalendar() {
  document.title = "Calendar";
  const today = startOfToday();
  const m = ui.calMonth || (ui.calMonth = new Date(today.getFullYear(), today.getMonth(), 1));
  const start = new Date(m); start.setDate(1 - m.getDay());
  const byDate = {};
  const add = (d, html) => d && (byDate[d] ||= []).push(html);
  if (!studio.loaded) loadStudio();
  const calOf = Object.fromEntries(studio.calendars.map((c) => [c.id, c]));
  for (const ev of studio.events) {
    const c = calOf[ev.cal];
    if (!c) continue;
    const label = `${ev.time ? `<span class="t">${esc(ev.time)}</span> ` : ""}${esc(ev.title)}`;
    for (let d = new Date(ev.start + "T12:00:00"); ymd(d) < ev.end; d.setDate(d.getDate() + 1))
      add(ymd(d), `<span class="e studio c-${c.color}" title="${esc(c.name)}: ${esc(ev.title)}">${label}</span>`);
  }
  for (const j of db.jobs) {
    add(j.shoot_date, `<a class="e" href="#/job/${j.id}">${jobName(j)}${j.travel ? " ✈︎" : ""}</a>`);
    add(j.retouch_due_date, `<a class="e retouch" href="#/job/${j.id}">${num(j)} retouch due</a>`);
  }
  let cells = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div class="dow">${d}</div>`).join("");
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    if (i === 35 && d.getMonth() !== m.getMonth()) break;
    const key = ymd(d);
    cells += `<div class="day ${d.getMonth() !== m.getMonth() ? "out" : ""} ${key === ymd(today) ? "today" : ""}"><div class="d">${d.getDate()}</div>${(byDate[key] || []).join("")}</div>`;
  }
  return `<div class="cal-head"><h1>${m.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h1>
      <div class="actions"><button class="plain" data-act="cal" data-step="-1" aria-label="Previous month">‹ Prev</button><button class="plain" data-act="cal" data-step="0">Today</button><button class="plain" data-act="cal" data-step="1" aria-label="Next month">Next ›</button></div></div>
    <div class="cal">${cells}</div>
    <p class="cal-key">${studio.calendars.map((c) => `<span class="e studio c-${c.color}">${esc(c.name)}${c.ok ? "" : ` <span class="muted">(couldn't load)</span>`}</span>`).join("")}
      ${studio.calendars.length ? "" : `<span class="muted">No calendars connected yet.</span>`}
      <button class="plain" data-act="cal-setup">${ui.calSetup ? "Close" : studio.calendars.length ? "Manage calendars" : "Connect a calendar"}</button></p>
    ${ui.calSetup ? calSetup() : ""}`;
}

function calSetup() {
  const colors = (on) => CAL_COLORS.map((k) => `<option value="${k}" ${k === on ? "selected" : ""}>${k[0].toUpperCase() + k.slice(1)}</option>`).join("");
  const next = CAL_COLORS[studio.calendars.length % CAL_COLORS.length];
  return `<section class="cal-setup">
    <h2>Calendars</h2>
    ${studio.calendars.length ? `<ul class="cal-list">${studio.calendars.map((c) => `<li>
      <span class="e studio c-${c.color}"></span>
      <input class="cal-name" data-calid="${c.id}" value="${esc(c.name)}" aria-label="Calendar name" autocomplete="off">
      <select class="cal-color" data-calid="${c.id}" aria-label="Colour">${colors(c.color)}</select>
      <button class="plain" data-act="cal-rm" data-id="${c.id}">Remove</button></li>`).join("")}</ul>` : ""}
    <h3>Connect a calendar</h3>
    <div class="cal-form">
      <input id="cal-new-name" placeholder="Name, e.g. Holds" autocomplete="off" aria-label="Calendar name">
      <input id="cal-new-url" placeholder="Paste the calendar's iCal address" autocomplete="off" aria-label="iCal address">
      <select id="cal-new-color" aria-label="Colour">${colors(next)}</select>
      <button data-act="cal-add">Connect</button>
    </div>
    <p class="muted small">Google Calendar: on a computer, open Settings, click the calendar on the left, then Integrate calendar, and copy <b>Secret address in iCal format</b>.
      Apple iCloud: share the calendar as a Public Calendar and copy the link. Outlook: Settings, Calendar, Shared calendars, Publish a calendar, and copy the ICS link.
      The calendar shows here read-only and updates every few minutes. Anyone with the address can read that calendar, so keep it private.</p>
  </section>`;
}

async function addCalendar() {
  const name = $("#cal-new-name").value.trim(), url = $("#cal-new-url").value.trim(), color = $("#cal-new-color").value;
  if (!url) return showMsg("Paste the calendar's iCal address first.", true);
  showMsg("Checking the calendar…");
  try {
    await api("POST", "/calendars", { name, url, color });
    showMsg(`Connected ${name || "Calendar"}.`);
    await loadStudio();
  } catch (err) { showMsg(err.message.replace("Couldn't save", "Couldn't connect"), true); }
}

async function removeCalendar(id) {
  try {
    const { calendar } = await api("DELETE", "/calendars/" + id);
    await loadStudio();
    if (calendar) showMsg(`Removed ${calendar.name}.`, false, async () => { await api("POST", "/calendars", calendar).catch((e) => showMsg(e.message, true)); loadStudio(); });
  } catch (err) { showMsg(err.message, true); }
}

async function loadStudio() {
  studio.loaded = true;
  try {
    const r = await api("GET", "/calendar");
    studio = { events: r.events || [], calendars: r.calendars || [], loaded: true };
    if (route().view === "calendar") render();
  } catch { /* calendar still shows jobs */ }
}

// ---------- Instructions ----------
function sampleBox() {
  const s = db.sample || {};
  const total = (s.job || 0) + (s.client || 0) + (s.lead || 0) + (s.note || 0);
  if (!total) return `<section class="sample-box done"><b>No sample data.</b> <span class="muted">Everything here is your own.</span></section>`;
  const parts = [[s.job, "job"], [s.client, "client"], [s.lead, "lead"], [s.note, "to-do"]].filter(([n]) => n).map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`);
  const list = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts.at(-1) : parts[0];
  return `<section class="sample-box">
    <div><b>Sample data</b><br>This copy has made-up examples in it (${list}) so you can see how everything works.
      When you're ready to start for real, remove them. Anything you've added yourself stays. If no jobs are left, numbering starts again at #1.</div>
    <div class="sample-act">${ui.sampleConfirm
      ? `<button class="pill danger" data-act="clear-sample">Yes, remove all sample data</button><button class="plain" data-act="sample-cancel">Cancel</button>`
      : `<button class="pill" data-act="clear-sample">Remove all sample data</button>`}</div>
  </section>`;
}

function viewHelp() {
  document.title = "Instructions";
  const sec = (title, body) => `<section class="part"><h2>${title}</h2>${body}</section>`;
  const ul = (items) => `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  return `<div class="help">
    <div class="head"><h1>Instructions</h1></div>
    ${sampleBox()}
    <p>Everything saves as you go. Most changes show an <b>Undo</b> for a few seconds at the top.</p>
    ${sec("The numbers at the top", ul([
      "<b>Receivables</b>: everything invoiced and not yet paid. <b>Overdue</b>: the part that is more than 30 days old.",
      "<b>Need to Bill</b>: jobs that are wrapped but not invoiced. <b>Active Jobs</b>: jobs not yet wrapped. <b>Owed to Crew</b>: crew you still have to pay.",
      "The coloured bar splits what you are owed by age: not due, 1–30, 31–60, 61–90 and 90+ days late (invoices are Net 30). Hover a block to see the jobs in it.",
      "The numbers update the moment you change something. The app also fetches fresh data when you come back to it and every 2 minutes, so a phone and a computer stay in step.",
    ]))}
    ${sec("Jobs", ul([
      "<b>New Job</b> gives the next job number. Numbers are never reused, even after a job is deleted.",
      "Jobs sort themselves into <b>Coming up</b>, <b>In post</b>, <b>To bill</b>, <b>Waiting on money</b>, <b>Crew to pay</b> and <b>Done</b>, from the shoot date and the boxes you tick. Done is folded away; click its title to open it.",
      "<b>Status</b>: click it to move a job along: Paperwork, In Edit, Retouching, Need to Bill, Shipped, Invoiced, Paid.",
      "<b>Progress</b>: shows the next step (Wrapped, Invoice sent, Paid, Pay crew). Click it to tick that step off.",
      "Drag a row into another section to move it there. Click a column title to sort; drag the edge of a title to make a column wider, double-click the edge to reset it.",
      "Click a row to see the job on the right. <b>Open job</b> shows every field; press <b>Edit</b> there to change them, add people and crew, links and notes.",
      "Budget turns green when paid and ochre when no final invoice amount is set. Owed turns red after 30 days. Part payments go in <b>Amount received</b>.",
      "Search finds jobs by number, client, job name, contact or notes.",
    ]))}
    ${sec("To-do sidebar", ul([
      "Type in <b>Add a to-do…</b> and press Enter for a quick note. Tick the circle when it's done.",
      "Below it: shoots <b>This week</b>, <b>Follow up leads</b> that are due, invoices to <b>Chase</b> (over 30 days) and <b>Pay crew</b>.",
      "Click <b>›</b> next to To do to fold the sidebar away to the right; click the <b>To do</b> tab to bring it back.",
    ]))}
    ${sec("Leads", ul([
      "People you're talking to who aren't clients yet, grouped <b>Hot</b>, <b>Warm</b> and <b>Cold</b> (Cold is folded away).",
      "<b>Follow up</b> shows how long until you should get back in touch: red when it's due, ochre within a week. Click it to pick a date.",
      "<b>Last contact</b>: click it and set the date you last reached out. The next follow-up fills in by itself: 2 weeks for Hot, a month for Warm, 3 months for Cold.",
      "Click a note to open the whole thing. The envelope opens the email thread, if you've pasted its link.",
      "Drag the ⠿ handle to reorder, or into another group. The × marks a lead <b>Won</b> or <b>Dead</b>, or deletes it. Leads with no contact in 6 months fade out.",
    ]))}
    ${sec("Clients", ul([
      "One row per client with their jobs, total billed, what they owe and their last job. Click a column title to sort.",
      "Click the status to set <b>Active</b>, <b>Lead</b> or <b>Dead</b>. Click a name to see the client's details and every job.",
    ]))}
    ${sec("Calendar", ul([
      "Shoot days by month, plus retouching due dates.",
      "Click <b>Connect a calendar</b> under the month to add your own calendars (Google, Apple iCloud or Outlook): give it a name and a colour and paste its private iCal address. The steps for each are right there. Connect as many as you like, for example Holds in red and Confirmed in green.",
      "<b>Manage calendars</b> renames, recolours or removes them. They're read-only here: add and change events in the calendar itself.",
    ]))}
    ${sec("On a phone", ul([
      "Jobs, Leads and Clients turn into cards. Tap a job to open it full screen; tap a date to get the phone's date picker.",
      "Dragging doesn't work on a phone: use the status menu on jobs and the × menu on leads instead.",
      "In Safari, tap Share, then <b>Add to Home Screen</b> to use it like an app.",
    ]))}
    ${sec("Setting up (one time)", ul([
      "Needs a free Cloudflare account and a domain on it. Install Node, then in this folder run <code>npm install</code>.",
      "<code>npx wrangler d1 create job-tracker</code>, and paste the id it prints into <code>wrangler.jsonc</code>. Put your own address in <code>routes</code> there too.",
      "<code>npx wrangler d1 migrations apply job-tracker --remote</code>, then <code>npx wrangler deploy</code>.",
      "In Cloudflare Zero Trust, add an <b>Access</b> application for that address that only lets your own email in. Without it anyone with the link could see your jobs.",
      "Calendars (optional): connect them in the app, on the Calendar tab (see Calendar above). If you're not on Eastern time, change <code>TZ</code> near the calendar code in <code>worker/index.js</code> (for example America/Chicago) and deploy again.",
      "To try it on your computer first: <code>npm run db:migrate</code>, <code>npm run db:example</code> for one example of each, then <code>npm run dev</code> and open http://localhost:8787.",
      "Back up before changing the database: <code>npx wrangler d1 export job-tracker --remote --output backup.sql</code>.",
    ]))}
  </div>`;
}

// ---------- Leads ----------
const HEATS = ["Hot", "Warm", "Cold"];
const NEXT_GAP = { Hot: 14, Warm: 30, Cold: 90 }; // days to the next follow-up after you reach out
const leadDue = (l) => l.status === "Open" && l.follow_up && l.follow_up <= todayStr();
const plusDays = (n) => { const d = startOfToday(); d.setDate(d.getDate() + n); return ymd(d); };

function viewLeads() {
  document.title = "Leads";
  const open = db.leads.filter((l) => l.status === "Open");
  const groups = HEATS.map((h) => [h, leadGroup({ heat: h })]);
  const closed = db.leads.filter((l) => l.status !== "Open");
  const due = open.filter(leadDue).length;
  let headed = false; // column headers only on the first table
  const table = (list) => { const t = leadsTable(list, !headed); headed = true; return t; };
  const sec = ([h, list]) => {
    const collapsed = h === "Cold" && !ui.showCold;
    const title = h === "Cold" ? `<a href="#" data-act="toggle-cold">${h} <span class="caret">${collapsed ? "▸" : "▾"}</span></a>` : h;
    return `<section class="group lead-group" data-heat="${h}"><h2 class="group-h heat-${h.toLowerCase()}">${title} <span class="count">— ${list.length}</span></h2>
      ${collapsed ? "" : list.length ? table(list) : `<p class="muted drop-hint">Drag a lead here.</p>`}</section>`;
  };
  const sum = [due ? `<span class="red">${due} due</span>` : `<span>Nothing due</span>`,
    ...groups.map(([h, l]) => `<span class="heat-${h.toLowerCase()}">${l.length} ${h.toLowerCase()}</span>`)].join(`<span class="dot">·</span>`);
  const closedSec = (st) => {
    const list = leadGroup({ status: st }), open_ = ui["show" + st];
    return `<section class="group lead-group closed" data-status="${st}"><h2 class="group-h lead-${st.toLowerCase()}"><a href="#" data-act="toggle-closed-leads" data-st="${st}">${st} <span class="caret">${open_ ? "▾" : "▸"}</span></a> <span class="count">— ${list.length}</span></h2>
      ${open_ ? (list.length ? table(list) : `<p class="muted drop-hint">Drag a lead here.</p>`) : ""}</section>`;
  };
  return `<div class="head"><h1>Leads</h1><p class="lead-sum">${sum}</p><div class="actions"><button data-act="new-lead">New Lead</button></div></div>
    ${groups.map(sec).join("")}
    <div class="closed-row">${closedSec("Won")}${closedSec("Dead")}</div>`;
}

// Leads in a group, in your hand-set order (new ones last, by follow-up date)
const leadSort = (p, q) => (p.sort_order ?? 1e9) - (q.sort_order ?? 1e9) || (p.follow_up || "9999").localeCompare(q.follow_up || "9999") || p.id - q.id;
function leadGroup({ heat, status }) {
  return db.leads.filter((l) => (status ? l.status === status : l.status === "Open" && l.heat === heat)).sort(leadSort);
}

// "Today", "in 3 days", "2 wks overdue"
function whenText(d) {
  if (!d) return "Set date";
  const days = Math.round((new Date(d + "T12:00:00") - new Date(todayStr() + "T12:00:00")) / 864e5);
  const span = (n) => (n < 14 ? `${n} day${n === 1 ? "" : "s"}` : n < 60 ? `${Math.round(n / 7)} wks` : `${Math.round(n / 30)} mos`);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days < 0 ? `${span(-days)} overdue` : `in ${span(days)}`;
}
const whenCls = (l) => { if (!l.follow_up || l.status !== "Open") return "muted"; const d = l.follow_up, t = todayStr(); return d <= t ? "red" : d <= plusDays(7) ? "ochre" : "muted"; };
const isStale = (l) => !l.last_contact || l.last_contact < plusDays(-183);

const LEAD_COLS = [["l_x", "", "44px"], ["l_who", "Name", "24%"], ["l_fu", "Follow up", "120px"],
  ["l_last", "Last contact", "118px"], ["l_notes", "Notes", "auto"], ["l_act", "", "44px"]];

function leadsTable(list, withHead = true) {
  const inp = (l, f, ph, cls = "") => `<input class="cell ${cls}" data-kind="lead" data-field="${f}" data-id="${l.id}" value="${esc(l[f] ?? "")}" placeholder="${ph}" aria-label="${f}">`;
  const rows = list.map((l) => `<tr data-lead="${l.id}" class="${l.status !== "Open" ? "closed" : ""} ${isStale(l) ? "stale" : ""}">
    <td class="lead-x"><span class="grab" draggable="true" title="Drag to Hot, Warm or Cold" aria-hidden="true">⠿</span><button class="plain x" data-act="lead-menu" data-id="${l.id}" title="Won, dead or delete" aria-label="Lead options">×</button></td>
    <td class="who">${inp(l, "name", "Name", "nm")}${inp(l, "company", "Company", "co")}</td>
    <td class="fu"><span class="when ${whenCls(l)}" role="button" tabindex="0" data-act="pick-date" data-id="${l.id}" title="${l.follow_up ? fmtDate(l.follow_up, true) : "Pick a date"}">${whenText(l.follow_up)}</span>
      <input type="date" class="cell fu-date" data-kind="lead" data-field="follow_up" data-id="${l.id}" value="${l.follow_up ?? ""}" tabindex="-1" aria-label="Follow up date"></td>
    <td class="last"><span class="when" role="button" tabindex="0" data-act="pick-date" title="Change last contact">${l.last_contact ? fmtDate(l.last_contact) : "—"}</span>
      <input type="date" class="cell fu-date" data-kind="lead" data-field="last_contact" data-id="${l.id}" value="${l.last_contact ?? ""}" tabindex="-1" aria-label="Last contact date"></td>
    <td class="note-td"><textarea class="cell lead-note" rows="1" data-kind="lead" data-field="notes" data-id="${l.id}" placeholder="Notes" aria-label="Notes">${esc(l.notes ?? "")}</textarea></td>
    <td class="lead-act">${l.link ? `<a class="mail" href="${esc(l.link)}" target="gmail" title="Open the email thread in Gmail" aria-label="Open email thread"><svg viewBox="0 0 16 12" width="15" height="11" aria-hidden="true"><rect x=".75" y=".75" width="14.5" height="10.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M1.2 1.5 8 6.6l6.8-5.1" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></a>` : ""}</td>
  </tr>`).join("");
  const head = withHead ? `<thead><tr>${LEAD_COLS.map(([k, label]) => `<th>${label}<span class="grip" data-grip="${k}" title="Drag to resize · double-click to reset"></span></th>`).join("")}</tr></thead>` : "";
  return `<div class="tbl"><table class="jobs leads ${withHead ? "" : "nohead"}"><colgroup>${LEAD_COLS.map(([k, , w]) => `<col data-col="${k}" style="width:${colW[k] ? colW[k] + "px" : w}">`).join("")}</colgroup>
    ${head}<tbody>${rows}</tbody></table></div>`;
}

function openLeadMenu(anchor, l) {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  menuEl = document.createElement("div");
  menuEl.className = "menu";
  menuEl.setAttribute("role", "menu");
  const opts = l.status === "Open" ? [["Won", "Won"], ["Dead", "Dead"]] : [["Open", "Reopen"]];
  menuEl.innerHTML = opts.map(([v, t]) => `<div role="menuitem" data-ls="${v}">${t}</div>`).join("") + `<hr><div role="menuitem" data-ls="delete" class="red">Delete</div>`;
  menuEl.style.left = Math.min(r.left, innerWidth - 160) + "px";
  menuEl.style.top = r.bottom + 2 + "px";
  menuEl.addEventListener("click", (e) => {
    const v = e.target.closest("[data-ls]")?.dataset.ls;
    if (!v) return;
    closeMenu();
    const who = l.name || l.company || "lead";
    if (v === "delete") {
      db.leads = db.leads.filter((x) => x !== l); render();
      api("DELETE", `/leads/${l.id}`).catch((err) => { showMsg(err.message, true); load(); });
      showMsg(`Deleted ${who}`, false, async () => {
        const { id: _, created_at, ...fields } = l;
        try { const { lead } = await api("POST", "/leads", fields); db.leads.push(lead); render(); } catch (err) { showMsg(err.message, true); }
      });
    } else {
      const prev = l.status;
      save("lead", l, { status: v });
      showMsg(`${who}: ${v === "Open" ? "reopened" : v.toLowerCase()}`, false, () => save("lead", l, { status: prev }));
    }
  });
  document.body.appendChild(menuEl);
  fitMenu(anchor);
}

async function newLead() {
  try {
    const { lead } = await api("POST", "/leads", { heat: "Warm", follow_up: todayStr() });
    db.leads.push(lead); render();
    document.querySelector(`input[data-kind="lead"][data-field="name"][data-id="${lead.id}"]`)?.focus();
  } catch (e) { showMsg(e.message, true); }
}

// ---------- Router ----------
function route() {
  const [view, id] = location.hash.replace(/^#\/?/, "").split("/");
  return { view: view || "jobs", id: id ? Number(id) : null };
}
let lastRoute = "";
function render() {
  const r = route();
  const key = r.view + "/" + r.id;
  if (key !== lastRoute) { ui.editing = ui.editNext === key; ui.editNext = null; lastRoute = key; }
  if (ui.selected && !jobById(ui.selected)) ui.selected = null;
  renderStrip();
  const tab = { job: "jobs", client: "clients" }[r.view] || r.view;
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
  const html = { jobs: viewJobs, job: () => viewJob(r.id), clients: viewClients, client: () => viewClient(r.id), calendar: viewCalendar, leads: viewLeads, help: viewHelp }[r.view]?.() ?? viewJobs();
  const focused = document.activeElement?.id;
  const sideScroll = $(".side")?.scrollTop;
  $("#view").innerHTML = html;
  if (sideScroll && $(".side")) $(".side").scrollTop = sideScroll;
  if (focused === "q") { const q = $("#q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}
window.addEventListener("hashchange", () => { closeMenu(); showMsg(""); render(); window.scrollTo(0, 0); });

// ---------- New and Duplicate (numbers are assigned by the server) ----------
async function newJob(clientId = null) {
  try {
    const { job } = await api("POST", "/jobs", { client_id: clientId });
    db.jobs.push(job);
    openNew(job);
  } catch (e) { showMsg(e.message, true); }
}

async function duplicateJob(src) {
  try {
    const { job, people } = await api("POST", `/jobs/${src.id}/duplicate`, {});
    db.jobs.push(job);
    db.people.push(...people);
    openNew(job);
  } catch (e) { showMsg(e.message, true); }
}

async function newClient() {
  try {
    const { client } = await api("POST", "/clients", {});
    db.clients.push(client);
    ui.editNext = "client/" + client.id;
    location.hash = `#/client/${client.id}`;
  } catch (e) { showMsg(e.message, true); }
}

function openNew(j) {
  ui.editNext = "job/" + j.id;
  location.hash = `#/job/${j.id}`;
}

// ---------- Field Notes link ----------
function stripEmpty(v) {
  if (Array.isArray(v)) { const a = v.map(stripEmpty).filter((x) => x !== undefined); return a.length ? a : undefined; }
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) { const s = stripEmpty(x); if (s !== undefined) o[k] = s; }
    return Object.keys(o).length ? o : undefined;
  }
  return v === "" || v == null ? undefined : v;
}
async function fieldNotesLink(j) {
  const payload = stripEmpty({
    job: {
      num: clientOf(j)?.name, client: j.venue, date: j.shoot_date, call: j.call_time, wrap: j.wrap_time,
      notes: [`Job #${num(j)}`, j.notes].filter(Boolean).join("\n"),
    },
    people: peopleOf(j).map((p) => ({ name: p.name, role: p.role, co: p.company, tel: p.phone, mail: p.email, note: p.note })),
    place: { addr: j.address, city: j.city, coord: j.coord, access: j.access_notes },
  }) || {};
  const stream = new Blob([JSON.stringify(payload)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${FIELD_NOTES_URL}#z=${b64}`;
}

// ---------- Status menu ----------
// Stored as Active, Lead, Inactive (the database's allowed values); Inactive is shown as "Dead".
const CLIENT_STATUSES = ["Active", "Lead", "Inactive"];
const statusLabel = (s) => (s === "Inactive" ? "Dead" : s || "");
const clientStatusCell = (c) => `<span class="status cstat-${statusLabel(c.status).toLowerCase()}" role="button" tabindex="0" data-act="client-status" data-id="${c.id}">${statusLabel(c.status)}</span>`;
function openClientStatusMenu(anchor, c) {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  menuEl = document.createElement("div");
  menuEl.className = "menu";
  menuEl.setAttribute("role", "menu");
  menuEl.innerHTML = CLIENT_STATUSES.map((s) => `<div role="menuitem" data-cs="${s}" class="${s === c.status ? "on" : ""}">${statusLabel(s)}</div>`).join("");
  menuEl.style.left = Math.min(r.left, innerWidth - 160) + "px";
  menuEl.style.top = r.bottom + 2 + "px";
  menuEl.addEventListener("click", (e) => {
    const s = e.target.closest("[data-cs]")?.dataset.cs;
    if (!s) return;
    closeMenu();
    if (s === c.status) return;
    const prev = c.status;
    save("client", c, { status: s });
    showMsg(`${c.name} set to ${statusLabel(s)}`, false, () => save("client", c, { status: prev }));
  });
  document.body.appendChild(menuEl);
  fitMenu(anchor);
}
let menuEl = null;
// Keep a menu on screen: flip it above its button when there is no room below
function fitMenu(anchor) {
  const r = anchor.getBoundingClientRect(), m = menuEl.getBoundingClientRect();
  if (m.bottom > innerHeight - 8) menuEl.style.top = Math.max(8, r.top - m.height - 2) + "px";
  if (m.right > innerWidth - 8) menuEl.style.left = Math.max(8, innerWidth - m.width - 8) + "px";
}
function closeMenu() { menuEl?.remove(); menuEl = null; }
function openStatusMenu(anchor, j) {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  const cur = statusOf(j);
  menuEl = document.createElement("div");
  menuEl.className = "menu";
  menuEl.setAttribute("role", "menu");
  menuEl.innerHTML = LINE.map((s, i) =>
    `${i === STAGES.length ? '<hr>' : ""}<div role="menuitem" data-line="${s}" class="${s === cur ? "on" : ""}">${s}</div>`).join("");
  menuEl.style.left = Math.min(r.left, innerWidth - 160) + "px";
  menuEl.style.top = r.bottom + 2 + "px";
  menuEl.addEventListener("click", (e) => {
    const s = e.target.closest("[data-line]")?.dataset.line;
    if (!s) return;
    closeMenu();
    if (s !== cur) step(j, lineFields(s, j), `${num(j)} set to ${s}`);
  });
  document.body.appendChild(menuEl);
  fitMenu(anchor);
}
document.addEventListener("mousedown", (e) => { if (menuEl && !menuEl.contains(e.target) && !e.target.closest('[data-act="status"], [data-act="client-status"], [data-act="lead-menu"]')) closeMenu(); });
window.addEventListener("scroll", closeMenu, true);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (menuEl) return closeMenu();
  if (ui.selected && route().view === "jobs") { ui.selected = null; render(); }
});

// ---------- Events ----------
const view = $("#view");

view.addEventListener("click", async (e) => {
  const cTh = e.target.closest("th[data-csort]");
  if (cTh) {
    if (resizing || e.target.closest("[data-grip]")) return;
    const k = cTh.dataset.csort, cs = ui.clientSort;
    ui.clientSort = cs.key === k ? { key: k, dir: -cs.dir } : { key: k, dir: ["c_jobs", "c_billed", "c_out", "c_last"].includes(k) ? -1 : 1 };
    return render();
  }
  const sortTh = e.target.closest("th[data-sort]");
  if (sortTh && (resizing || e.target.closest("[data-grip]"))) return;
  if (sortTh) {
    const k = sortTh.dataset.sort;
    ui.sort = ui.sort.key === k ? { key: k, dir: -ui.sort.dir } : { key: k, dir: ["job_number", "shoot_date", "amount", "owed", "crew"].includes(k) ? -1 : 1 };
    return render();
  }

  const el = e.target.closest("[data-act]");
  if (!el) {
    // Click a row: open the job beside the table (Jobs tab) or go to it (client page)
    const row = e.target.closest("tr[data-row]");
    if (row && !e.target.closest("a, button, input")) {
      const id = Number(row.dataset.row);
      if (route().view === "jobs") { ui.selected = ui.selected === id ? null : id; render(); }
      else location.hash = `#/job/${id}`;
    }
    return;
  }
  const act = el.dataset.act;
  const id = Number(el.dataset.id);
  const r = route();
  const job = r.view === "job" ? jobById(r.id) : null;

  if (act === "select") {
    e.preventDefault(); ui.selected = id; render();
  } else if (act === "toggle-side") {
    localStorage.setItem("sideClosed", localStorage.getItem("sideClosed") === "1" ? "0" : "1"); render();
  } else if (act === "close") {
    ui.selected = null; render();
  } else if (act === "toggle-done") {
    e.preventDefault(); ui.showDone = !ui.showDone; render();
  } else if (act === "client-status") {
    menuEl ? closeMenu() : openClientStatusMenu(el, db.clients.find((c) => c.id === id));
  } else if (act === "status") {
    menuEl ? closeMenu() : openStatusMenu(el, jobById(id));
  } else if (act === "next") {
    const j = jobById(id), n = nextStep(j);
    if (n) step(j, n.on, `${num(j)}: ${n.label}`);
  } else if (act === "new-lead") {
    newLead();
  } else if (act === "toggle-closed-leads") {
    e.preventDefault(); ui["show" + el.dataset.st] = !ui["show" + el.dataset.st]; render();
  } else if (act === "lead-menu") {
    menuEl ? closeMenu() : openLeadMenu(el, db.leads.find((x) => x.id === id));
  } else if (act === "toggle-cold") {
    e.preventDefault(); ui.showCold = !ui.showCold; render();
  } else if (act === "pick-date") {
    const inp = el.parentElement.querySelector(".fu-date");
    try { inp.showPicker(); } catch { inp.focus(); }
  } else if (act === "lead-remove") {
    const l = db.leads.find((x) => x.id === id);
    if (!l) return;
    db.leads = db.leads.filter((x) => x !== l); render();
    api("DELETE", `/leads/${l.id}`).catch((err) => { showMsg(err.message, true); load(); });
    showMsg(`Removed ${l.name || l.company || "lead"}`, false, async () => {
      const { id: _, created_at, ...fields } = l;
      try { const { lead } = await api("POST", "/leads", fields); db.leads.push(lead); render(); } catch (err) { showMsg(err.message, true); }
    });
  } else if (act === "lead-heat") {
    const l = db.leads.find((x) => x.id === id);
    save("lead", l, { heat: HEATS[(HEATS.indexOf(l.heat) + 1) % HEATS.length] });
  } else if (act === "lead-touched") {
    const l = db.leads.find((x) => x.id === id);
    const prev = { last_contact: l.last_contact ?? null, follow_up: l.follow_up ?? null };
    const next = plusDays(NEXT_GAP[l.heat]);
    save("lead", l, { last_contact: todayStr(), follow_up: next });
    showMsg(`${l.name || l.company || "Lead"}: next follow-up ${fmtDate(next)}`, false, () => save("lead", l, prev));
  } else if (act === "note-done") {
    const n = db.notes.find((x) => x.id === id);
    if (!n) return;
    db.notes = db.notes.filter((x) => x !== n); render();
    const undo = () => { db.notes.push(n); db.notes.sort((p, q) => p.id - q.id); render(); api("PATCH", `/notes/${n.id}`, { done: 0 }).catch((err) => showMsg(err.message, true)); };
    showMsg(`Done: ${n.text}`, false, undo);
    api("PATCH", `/notes/${n.id}`, { done: 1 }).catch((err) => { showMsg(err.message, true); load(); });
  } else if (act === "todo-key") {
    const j = jobById(id), t = todoItems(j).find((x) => x.key === el.dataset.key);
    if (t) step(j, t.done ? t.off : t.on, `${num(j)}: ${t.label}${t.done ? " unticked" : ""}`);
  } else if (act === "setstage") {
    const j = jobById(id), s = el.dataset.stage;
    if (s !== j.stage) save("job", j, FINISHED_STAGES.includes(s) ? { stage: s, finished: 1 } : { stage: s });
  } else if (act === "flag") {
    const j = jobById(id), f = el.dataset.field;
    save("job", j, { [f]: j[f] ? 0 : 1 });
  } else if (act === "new") {
    newJob(el.dataset.client ? Number(el.dataset.client) : null);
  } else if (act === "new-client") {
    newClient();
  } else if (act === "edit") {
    ui.editing = !ui.editing; render();
  } else if (act === "dup") {
    duplicateJob(job);
  } else if (act === "delete") {
    if (confirm(`Delete job ${num(job)}${job.slug ? ", " + job.slug : ""}? This can't be undone.`)) {
      try {
        await api("DELETE", `/jobs/${job.id}`);
        db.jobs = db.jobs.filter((j) => j !== job);
        db.people = db.people.filter((p) => p.job_id !== job.id);
        location.hash = "#/jobs";
      } catch (err) { showMsg(err.message, true); }
    }
  } else if (act === "fieldnotes") {
    try {
      await navigator.clipboard.writeText(await fieldNotesLink(jobById(id) || job));
      showMsg("Field Notes link copied");
    } catch {
      showMsg("Couldn't copy the link", true);
    }
  } else if (act === "crew") {
    const p = db.people.find((x) => x.id === id);
    save("person", p, { is_crew: p.is_crew ? 0 : 1 });
  } else if (act === "add-person") {
    try {
      const { person } = await api("POST", "/people", { job_id: job.id });
      db.people.push(person);
      render();
      const inputs = view.querySelectorAll('[data-kind="person"][data-field="name"]');
      inputs[inputs.length - 1]?.focus();
    } catch (err) { showMsg(err.message, true); }
  } else if (act === "rm-person") {
    const before = db.people;
    db.people = db.people.filter((p) => p.id !== id); render();
    api("DELETE", `/people/${id}`).catch((err) => { db.people = before; render(); showMsg(err.message, true); });
  } else if (act === "add-link") {
    // A blank pair stays local until it has a label or URL
    job.creative_links = [...(job.creative_links || []), { label: "", url: "" }];
    render();
    const inputs = view.querySelectorAll('[data-kind="link"][data-field="label"]');
    inputs[inputs.length - 1]?.focus();
  } else if (act === "rm-link") {
    save("job", job, { creative_links: job.creative_links.filter((_, i) => i !== id) });
  } else if (act === "clear-sample") {
    if (!ui.sampleConfirm) { ui.sampleConfirm = true; return render(); }
    ui.sampleConfirm = false;
    try {
      await api("POST", "/sample/clear", {});
      await load();
      showMsg("Sample data removed. You're starting fresh.");
    } catch (err) { showMsg(err.message, true); render(); }
  } else if (act === "sample-cancel") {
    ui.sampleConfirm = false;
    render();
  } else if (act === "cal-setup") {
    ui.calSetup = !ui.calSetup;
    render();
    if (ui.calSetup && !studio.calendars.length) $("#cal-new-name")?.focus();
  } else if (act === "cal-add") {
    addCalendar();
  } else if (act === "cal-rm") {
    removeCalendar(Number(el.dataset.id));
  } else if (act === "cal") {
    const stepN = Number(el.dataset.step), m = ui.calMonth;
    ui.calMonth = stepN === 0 ? null : new Date(m.getFullYear(), m.getMonth() + stepN, 1);
    render();
  }
});

// ---------- Drag a job to another section ----------
let dragId = null;
function endDrag() {
  dragId = null;
  view.querySelectorAll(".over, .dragged").forEach((x) => x.classList.remove("over", "dragged"));
  $("#groups")?.classList.remove("dragging");
}
view.addEventListener("dragstart", (e) => {
  const row = e.target.closest?.("tr[data-row][draggable]");
  if (!row) return;
  dragId = Number(row.dataset.row);
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", String(dragId));
  closeMenu();
  // Defer so the drag image is taken before the row fades and empty sections open up
  setTimeout(() => { if (dragId) { row.classList.add("dragged"); $("#groups")?.classList.add("dragging"); } }, 0);
});
view.addEventListener("dragover", (e) => {
  const g = dragId && e.target.closest(".group[data-phase]");
  if (!g) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  view.querySelectorAll(".group.over").forEach((x) => x !== g && x.classList.remove("over"));
  g.classList.add("over");
});
view.addEventListener("drop", (e) => {
  const g = e.target.closest(".group[data-phase]");
  if (!g || !dragId) return;
  e.preventDefault();
  const j = jobById(dragId);
  endDrag();
  if (j) dropJob(j, g.dataset.phase);
});
view.addEventListener("dragend", endDrag);

view.addEventListener("keydown", (e) => {
  if (e.target.id === "cal-new-url" && e.key === "Enter") { e.preventDefault(); return addCalendar(); }
  if (e.target.id === "note-new" && e.key === "Enter") {
    const text = e.target.value.trim();
    if (!text) return;
    e.preventDefault();
    api("POST", "/notes", { text }).then(({ note }) => { db.notes.push(note); render(); $("#note-new")?.focus(); })
      .catch((err) => showMsg(err.message, true));
    return;
  }
  if ((e.key === " " || e.key === "Enter") && e.target.matches(".box, .status, .next, .stages li, .heat, .when")) { e.preventDefault(); e.target.click(); }
});

view.addEventListener("input", (e) => {
  if (e.target.id === "q") { ui.q = e.target.value; $("#groups").innerHTML = groupsHtml(); }
});

// Edits commit on change (blur / enter), optimistic
view.addEventListener("change", (e) => {
  const t = e.target, { kind, field } = t.dataset;
  if (t.dataset.calid) {
    const body = t.classList.contains("cal-color") ? { color: t.value } : { name: t.value };
    api("PATCH", "/calendars/" + t.dataset.calid, body).then(() => loadStudio()).catch((err) => showMsg(err.message, true));
    return;
  }
  if (t.classList.contains("csort")) { ui.clientSort = { key: t.value, dir: t.value === "c_name" ? 1 : -1 }; return render(); }
  if (!kind) return;
  const id = Number(t.dataset.id);
  let v = t.value;
  if (t.type === "number" || field === "client_id") v = v === "" ? null : Number(v);
  else if (v === "") v = null;

  if (kind === "lead") {
    const l = db.leads.find((x) => x.id === id);
    if (!l) return;
    if (field === "last_contact" && v && l.status === "Open") {
      const d = new Date(v + "T12:00:00"); d.setDate(d.getDate() + NEXT_GAP[l.heat]);
      const follow_up = d.toISOString().slice(0, 10), prev = { last_contact: l.last_contact, follow_up: l.follow_up };
      save("lead", l, { last_contact: v, follow_up });
      return showMsg(`Next follow-up ${fmtDate(follow_up)}`, false, () => save("lead", l, prev));
    }
    return save("lead", l, { [field]: v }, { soft: ["name", "company", "notes"].includes(field) });
  }
  if (kind === "job") {
    const j = jobById(id);
    if (field === "job_number") {
      // Typed as one value: digits, then up to 3 letters (744 or 744B)
      const m = String(t.value).trim().toUpperCase().match(/^(\d+)\s*([A-Z]{0,3})$/);
      if (!m || Number(m[1]) < 1) { showMsg("Job number must be digits, then up to 3 letters, like 744B", true); return render(); }
      const n = Number(m[1]), sfx = m[2];
      if (db.jobs.some((x) => x !== j && x.job_number === n && (x.job_suffix || "") === sfx)) { showMsg(`Job ${n}${sfx} already exists`, true); return render(); }
      return save("job", j, { job_number: n, job_suffix: sfx }, { soft: true });
    }
    save("job", j, { [field]: v }, { soft: true });
  } else if (kind === "person") {
    save("person", db.people.find((x) => x.id === id), { [field]: v }, { soft: true });
  } else if (kind === "link") {
    const j = jobById(route().id);
    const links = j.creative_links.map((l, i) => (i === id ? { ...l, [field]: v ?? "" } : l));
    save("job", j, { creative_links: links }, { soft: true });
  } else if (kind === "client") {
    save("client", db.clients.find((x) => x.id === id), { [field]: v }, { soft: true });
  }
});

load();

// ---------- Document viewer ----------
// Drive PDFs (estimates, invoices) open beside the page instead of a new tab.
// Ctrl/Cmd-click still opens Drive in a new tab.
const driveId = (url) => (/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/.exec(url || "") || [])[1];
function openViewer(url, title) {
  const id = driveId(url);
  let v = $("#viewer");
  if (!v) { v = document.createElement("aside"); v.id = "viewer"; v.className = "viewer"; document.body.append(v); }
  v.innerHTML = `<div class="vbar"><span class="vtitle">${esc(title)}</span>
    <a href="${esc(url)}" target="_blank" rel="noopener">Open in Drive</a>
    <button class="plain" data-close-viewer aria-label="Close">×</button></div>
    <iframe src="https://drive.google.com/file/d/${id}/preview" title="${esc(title)}" allow="autoplay"></iframe>`;
  v.hidden = false;
}
const closeViewer = () => { const v = $("#viewer"); if (v) { v.hidden = true; v.innerHTML = ""; } };
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-close-viewer]")) return closeViewer();
  const a = e.target.closest("a[href]");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !driveId(a.href)) return;
  e.preventDefault();
  e.stopPropagation();
  openViewer(a.href, a.title || a.textContent.trim());
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#viewer") && !$("#viewer").hidden) { e.stopImmediatePropagation(); closeViewer(); } }, true);

// Drag a lead by its handle into Hot, Warm or Cold
let dragLead = null;
view.addEventListener("dragstart", (e) => {
  const g = e.target.closest?.(".grab");
  const row = g?.closest("tr[data-lead]");
  if (!row) return;
  dragLead = Number(row.dataset.lead);
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", String(dragLead));
  e.dataTransfer.setDragImage(row, 20, 12);
  setTimeout(() => row.classList.add("dragged"), 0);
});
view.addEventListener("dragover", (e) => {
  const sec = dragLead && e.target.closest(".lead-group[data-heat], .lead-group[data-status]");
  if (!sec) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  view.querySelectorAll(".lead-group.over").forEach((x) => x !== sec && x.classList.remove("over"));
  sec.classList.add("over");
  view.querySelectorAll("tr.drop-before, tr.drop-after").forEach((x) => x.classList.remove("drop-before", "drop-after"));
  const tr = e.target.closest("tr[data-lead]");
  if (tr && sec.contains(tr) && Number(tr.dataset.lead) !== dragLead) {
    const r = tr.getBoundingClientRect();
    tr.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  }
});
view.addEventListener("drop", (e) => {
  const sec = e.target.closest(".lead-group[data-heat], .lead-group[data-status]");
  if (!sec || !dragLead) return;
  e.preventDefault();
  const l = db.leads.find((x) => x.id === dragLead);
  const mark = view.querySelector("tr.drop-before, tr.drop-after");
  const anchor = mark && Number(mark.dataset.lead), after = mark?.classList.contains("drop-after");
  endLeadDrag();
  if (!l) return;
  const target = sec.dataset.status ? { status: sec.dataset.status } : { heat: sec.dataset.heat, status: "Open" };
  const moved = !Object.keys(target).every((k) => l[k] === target[k]);
  // New order for the target group: the dragged lead goes before/after the marked row, or last
  const list = leadGroup(sec.dataset.status ? { status: target.status } : { heat: target.heat }).filter((x) => x !== l);
  let at = list.length;
  if (anchor) { const i = list.findIndex((x) => x.id === anchor); if (i >= 0) at = i + (after ? 1 : 0); }
  list.splice(at, 0, l);
  const before = new Map(db.leads.map((x) => [x, { heat: x.heat, status: x.status, sort_order: x.sort_order }]));
  list.forEach((x, i) => {
    const ch = x === l ? { ...target, sort_order: i + 1 } : { sort_order: i + 1 };
    if (Object.keys(ch).some((k) => x[k] !== ch[k])) save("lead", x, ch);
  });
  const undo = () => before.forEach((v, x) => { if (Object.keys(v).some((k) => x[k] !== v[k])) save("lead", x, v); });
  showMsg(moved ? `${l.name || l.company || "Lead"} moved to ${sec.dataset.status || sec.dataset.heat}` : "Order saved", false, undo);
});
function endLeadDrag() { dragLead = null; view.querySelectorAll(".lead-group.over, tr.dragged, tr.drop-before, tr.drop-after").forEach((x) => x.classList.remove("over", "dragged", "drop-before", "drop-after")); }
view.addEventListener("dragend", endLeadDrag);

// Keep password managers (Dashlane, 1Password, LastPass, Bitwarden) out of this app's fields
function noAutofill(root = document) {
  root.querySelectorAll?.("input, textarea, select").forEach((el) => {
    if (el.dataset.formType) return;
    el.setAttribute("data-form-type", "other"); // Dashlane
    el.setAttribute("autocomplete", "off");
    el.spellcheck = false;
    el.setAttribute("data-1p-ignore", "");
    el.setAttribute("data-lpignore", "true");
    el.setAttribute("data-bwignore", "");
  });
}
noAutofill();
new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && (n.matches?.("input, textarea, select") ? noAutofill(n.parentNode) : noAutofill(n)))))
  .observe(document.body, { childList: true, subtree: true });
