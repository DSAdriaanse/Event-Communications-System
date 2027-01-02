// E-mail, APRS.fi and the printable reports.
//
//   sendICSEmail            -> POST /api/functions/sendICSEmail
//   aprsFiTracker           -> POST /api/functions/aprsFiTracker  + cron every 5 minutes
//   generatePrintableReport -> GET  /api/functions/generatePrintableReport?eventId=&reportType=
//   everything              -> GET  /api/ecs/everything?eventId=
//
// Every handler is plain synchronous goja code (no async/await, no fetch -> $http.send).

const tzlib = require(`${__hooks}/lib/tz.js`);
const brand = require(`${__hooks}/lib/branding.js`);

// ------------------------------------------------------------------ helpers

function isoDate(v) {
  // PocketBase "2026-04-04 16:02:22.597Z"  ->  "2026-04-04T16:02:22.597Z" (what the UI expects)
  if (typeof v !== "string" || !v) return v;
  return v.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, "$1T$2");
}

/** PocketBase record -> plain object (ISO timestamps). */
function plain(rec) {
  const o = JSON.parse(JSON.stringify(rec));
  delete o.collectionId;
  delete o.collectionName;
  o.created_date = isoDate(o.created_date);
  o.updated_date = isoDate(o.updated_date);
  return o;
}

const HTML = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const RICH = ["discussion", "conops_comms"];   // written with the rich text editor: these are HTML on purpose

/** Copy with every string escaped for an HTML template (reports and e-mails are built from strings). */
function escapeDeep(v) {
  if (typeof v === "string") return v.replace(/[&<>"']/g, (c) => HTML[c]);
  if (Array.isArray(v)) return v.map(escapeDeep);
  if (v && typeof v === "object") {
    const o = {};
    Object.keys(v).forEach((k) => { o[k] = RICH.indexOf(k) !== -1 ? v[k] : escapeDeep(v[k]); });
    return o;
  }
  return v;
}

/** All records of a collection matching a filter, as plain objects. */
function fetchAll(collection, filter, sort, limit, params) {
  const recs = $app.findRecordsByFilter(collection, filter || "", sort || "", limit || 0, 0, params || {});
  return recs.map(plain);
}

function byEvent(collection, eventId, sort, limit) {
  return fetchAll(collection, "event_id = {:eid}", sort, limit, { eid: eventId });
}

/** The caller may touch `eventId` if they are admin or their session is bound to it. */
function canAccess(e, eventId) {
  const auth = e.auth;
  if (!auth || auth.collection().name !== "ecs_users") return false;
  return auth.getString("role") === "admin" || auth.getString("event_id") === eventId;
}

function authLabel(e) {
  return (e.auth && e.auth.getString("label")) || "";
}

function body(e) {
  return e.requestInfo().body || {};
}

function err(e, status, message) {
  return e.json(status, { error: message });
}

// ------------------------------------------------------------------ aprsFiTracker

const APRS_COOLDOWN_MS = 5 * 60 * 1000;

/** The aprs.fi key: set by an admin in the app (ECS Configuration), else the env file's APRS_FI_API_KEY. */
function aprsKey() {
  try {
    const v = $app.findFirstRecordByData("app_config", "key", "aprs_api_key").getString("value").trim();
    if (v) return v;
  } catch (_) { /* not set in the app */ }
  return String($os.getenv("APRS_FI_API_KEY") || "").trim();
}

function aprsFiTracker() {
  const key = aprsKey();
  if (!key) return { status: 200, body: { skipped: true, reason: "No aprs.fi API key set (an admin can add it under ECS Configuration)" } };

  // 1. cooldown — only one real APRS.fi call per 5 minutes, no matter how many browsers ask
  let lastRun = null;
  try { lastRun = $app.findFirstRecordByData("app_config", "key", "aprs_last_run"); } catch (_) { /* first run */ }
  const now = Date.now();
  if (lastRun) {
    const prev = parseInt(lastRun.getString("value"), 10);
    if (!isNaN(prev) && now - prev < APRS_COOLDOWN_MS) {
      return { status: 200, body: { message: "Skipping — cooldown active", next_run_in_s: Math.ceil((prev + APRS_COOLDOWN_MS - now) / 1000) } };
    }
  }
  // 2. stamp immediately so concurrent callers skip
  if (lastRun) {
    lastRun.set("value", String(now));
    $app.save(lastRun);
  } else {
    const r = new Record($app.findCollectionByNameOrId("app_config"));
    r.set("key", "aprs_last_run");
    r.set("value", String(now));
    $app.save(r);
  }

  // 3. planning/active events only
  const events = $app.findRecordsByFilter("events", "status = 'Planning' || status = 'Active'", "", 0, 0);
  if (events.length === 0) return { status: 200, body: { message: "No active or planning events found." } };
  const ids = events.map((x) => x.id).filter((id) => !require(`${__hooks}/lib/backup.js`).copyOf($app, id));          // the main server does that for a copy

  // 4. tracked stations + operators
  const tracked = [];
  [["aide_stations", "AideStation"], ["operators", "Operator"]].forEach(([col, type]) => {
    $app.findRecordsByFilter(col, "position_source = 'APRS.fi' && tracking_identifier != ''", "", 0, 0).forEach((r) => {
      if (ids.indexOf(r.getString("event_id")) === -1) return;
      tracked.push({ rec: r, type, identifier: r.getString("tracking_identifier").trim().toUpperCase() });
    });
  });
  const unique = tracked.map((t) => t.identifier).filter((v, i, a) => v && a.indexOf(v) === i);
  if (unique.length === 0) return { status: 200, body: { message: "No entities configured for APRS.fi tracking." } };

  // 5. query APRS.fi, which takes at most 20 names at a time. A batch that fails does not hold up the others.
  const pos = {};
  let found = 0, error = "";
  for (let i = 0; i < unique.length; i += 20) {
    try {
      const res = $http.send({
        url: `https://api.aprs.fi/api/get?name=${encodeURIComponent(unique.slice(i, i + 20).join(","))}&what=loc&apikey=${encodeURIComponent(key)}&format=json`,
        method: "GET",
        timeout: 20,
        headers: { "User-Agent": "ECS-PocketBase/1.0 (+https://github.com/DSAdriaanse/Event-Communications-System)" },
      });
      const data = res.json || {};
      if (data.result !== "ok") { error = String(data.description || data.result || res.statusCode); continue; }
      found += Number(data.found) || 0;
      (data.entries || []).forEach((en) => {
        if (en.name && en.lat && en.lng) pos[String(en.name).toUpperCase()] = { lat: parseFloat(en.lat), lng: parseFloat(en.lng) };
      });
    } catch (_) { error = "no answer"; }      // the exception holds the address, with the key in it
  }
  if (error) console.log("[ecs] APRS.fi error:", error);
  if (error && !Object.keys(pos).length) return { status: 500, body: { error: `APRS.fi error: ${error}` } };

  // 6. update positions
  let updated = 0;
  tracked.forEach((t) => {
    const p = pos[t.identifier];
    if (!p || (t.rec.getFloat("latitude") === p.lat && t.rec.getFloat("longitude") === p.lng)) return;          // it did not move
    t.rec.set("latitude", p.lat);
    t.rec.set("longitude", p.lng);
    $app.save(t.rec);
    updated++;
  });
  console.log(`[ecs] APRS.fi update complete: ${updated} entities updated.`);
  return { status: 200, body: { message: "APRS.fi tracking update complete", queried: unique.length, found, updated, ...(error ? { error: `APRS.fi error: ${error}` } : {}) } };
}

// ------------------------------------------------------------------ sendICSEmail

/** One HTML mail per recipient, through the service chosen under ECS Configuration (lib/notify.js). */
function sendToAll(recipients, subject, page) {
  const html = require(`${__hooks}/lib/copyright.js`).withCopyright(page);
  return require(`${__hooks}/lib/notify.js`).sendEmails(recipients.map((o) => ({ email: o.email, name: o.full_name || o.callsign })), subject, html);
}

function sendICSEmail(e) {
  const b = body(e);
  const eventId = b.event_id;
  const formType = b.form_type;
  if (!eventId || !formType) return err(e, 400, "Missing event_id or form_type");
  if (!canAccess(e, eventId)) return err(e, 403, "Forbidden");

  let event;
  try { event = plain($app.findRecordById("events", eventId)); } catch (_) { return err(e, 404, "Event not found"); }

  const incidentName = event.incident_name || event.name || "Unknown", tz = event.timezone || "America/Phoenix";
  const empty = { success: true, sent: 0, recipients: [], errors: [] };
  const alerts = require(`${__hooks}/lib/alerts.js`), record = $app.findRecordById("events", eventId);
  const bulletin = formType === "BULLETIN", form = bulletin ? null : require(`${__hooks}/lib/icsForms.js`).ICS.find((f) => f.id === formType && f.mail);
  if (!bulletin && !form) return err(e, 400, "Unknown form_type");
  // who, and in which words: the event's lists (lib/alerts.js)
  const kindId = bulletin ? "bulletin" : "reports", who = alerts.people($app, record, [kindId]);
  const recipients = who.filter((p) => p.e && p.op.getString("email")).map((p) => ({ email: p.op.getString("email"), full_name: p.op.getString("full_name"), callsign: p.op.getString("callsign") }))
    .filter((r, i, a) => a.findIndex((x) => x.email.trim().toLowerCase() === r.email.trim().toLowerCase()) === i);          // one to an address
  const origin = String(e.request.header.get("Origin") || ""), link = alerts.linkTo(record, bulletin ? "Bulletins" : "PaperForms", bulletin ? { event: eventId, open: String(b.bulletin_id || "") } : { event: eventId, ics: form.id }, origin);
  const w = alerts.words(record, kindId, {
    link,
    event: incidentName, type: bulletin ? "Bulletin" : form.name, priority: String(b.priority || ""), station: "", from: String(b.from_name || authLabel(e)), to: String(b.to || ""),
    time: tzlib.fmtShort(new Date().toISOString(), tz), subject: bulletin ? String(b.subject || "General Message") : form.name, number: String(b.message_number || ""),
  });
  if (bulletin) {
    const plainBody = String(b.message || "").replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
    const short = `${w.before}${w.whole ? `BULLETIN ${b.message_number || ""}: ${b.subject || ""}\n${plainBody}` : ""}${w.after}`.trim();
    try { alerts.add($app, record, who, String(b.bulletin_id || $security.randomString(15)), w.subject, short, null, false, link); } catch (ex) { console.log("[ecs] bulletin texts:", String(ex)); }
  }
  if (recipients.length === 0) return e.json(200, empty);
  let html = "";
  if (w.whole) {
    html = bulletin ? icsDocument("ICS213", event, `Sent by ${brand.esc(brand.who())}`, [Object.assign({}, b, { from_name: b.from_name || authLabel(e) })]) : icsDocument(form.id, event, `Sent by ${brand.esc(brand.who())}`);
    if (w.before.trim()) html = html.replace(/<body[^>]*>/i, (m) => `${m}<p>${alerts.htmlOf(w.before.trim(), link)}</p>`);
    if (w.after.trim()) html = html.replace(/<\/body>/i, () => `<p>${alerts.htmlOf(w.after.trim(), link)}</p></body>`);
  } else html = `<p>${alerts.htmlOf(w.before.trim(), link)}</p>`;
  return e.json(200, sendToAll(recipients, w.subject, html));
}

/** One ICS form of an event (its plain record), as a page. bulletins: only these, instead of all. */
function icsDocument(id, event, note, bulletins) {
  const forms = require(`${__hooks}/lib/icsForms.js`), tz = event.timezone || "America/Phoenix", d = { event: escapeDeep(event) };
  // each list is only read when the form asks for it
  const give = (name, read) => { let list = null; Object.defineProperty(d, name, { get: () => (list = list || read()) }); };
  ["aide_stations", "assignments", "operators", "frequencies", "resource_requests", "participants"].forEach((c) => give(c, () => escapeDeep(byEvent(c, event.id))));
  give("messages", () => escapeDeep(fetchAll("event_logs", "event_id = {:e} && type = 'communication'", "", 0, { e: event.id })));
  give("bulletins", () => (bulletins || byEvent("bulletins", event.id)).map((b) => Object.assign(escapeDeep(b), { message: String(b.message || "") })));      // written with the rich text editor
  const f = { at: (x) => tzlib.fmtShort(x, tz), full: (x) => tzlib.fmtYear(x, tz), zone: tzlib.zoneName(new Date(), tz) };
  return forms.paperDocument(`${forms.ICS.find((x) => x.id === id).name}: ${d.event.name}`, forms.icsForm(id, d, f, note).join(""));
}

// ------------------------------------------------------------ generatePrintableReport

const REPORTS = ["ICS201", "ICS204", "ICS205A", "ICS213", "ICS309", "ICS213RR"];          // also by number, from 1: links from before they had names

/** GET /api/ecs/report-key?eventId= : the key that makes this event's report links work. */
function reportKey(e) {
  const eventId = e.request.url.query().get("eventId");
  if (!eventId || !canAccess(e, eventId)) return err(e, 403, "Forbidden");
  let ev;
  try { ev = $app.findRecordById("events", eventId); } catch (_) { return err(e, 404, "Event not found"); }
  if (!ev.getString("report_key")) $app.save(ev);   // events from before report keys: the update hook adds one
  return e.json(200, { key: ev.getString("report_key") });
}

function generatePrintableReport(e) {
  const q = e.request.url.query(), eventId = q.get("eventId") || q.get("eventid"), reportType = q.get("reportType") || q.get("reportid"), key = q.get("key");
  if (!eventId || !reportType) return err(e, 400, "Missing required fields: eventId and reportType");

  // Same answer for an unknown event and a wrong key, so the link cannot be used to probe for events.
  const DENIED = "This report link is not valid. Copy a new one from API Interface in the app.";
  let rec;
  try { rec = $app.findRecordById("events", eventId); } catch (_) { return err(e, 403, DENIED); }
  const want = rec.getString("report_key");
  const keyOk = !!want && $security.equal(String(key || ""), want);
  if (!keyOk && !canAccess(e, eventId)) return err(e, 403, DENIED);
  const id = REPORTS[Number(reportType) - 1] || String(reportType).toUpperCase();
  if (REPORTS.indexOf(id) < 0) return err(e, 400, `There is no report "${reportType}". There are: ${REPORTS.join(", ")}`);
  return page(e, icsDocument(id, plain(rec)));
}

/** GET /api/ecs/everything?eventId= : all of an event that a person can read (lib/everything.js). Only for who is signed in to it. */
function everything(e) {
  const eventId = String(e.request.url.query().get("eventId") || "");
  if (!canAccess(e, eventId)) return err(e, 403, "Forbidden");
  return page(e, require(`${__hooks}/lib/everything.js`).report($app, eventId));
}

function page(e, html) {
  // Reports interpolate stored text — forbid scripts outright (defence in depth).
  e.response.header().set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; font-src data:");
  e.response.header().set("X-Content-Type-Options", "nosniff");
  e.response.header().set("Cache-Control", "no-store");
  return e.html(200, require(`${__hooks}/lib/copyright.js`).withCopyright(html));
}

module.exports = {
  sendICSEmail, aprsFiTracker, generatePrintableReport, reportKey, everything,
  canAccess, plain,
};
