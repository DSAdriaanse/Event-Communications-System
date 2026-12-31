// Backend "functions" for ECS (export/import, e-mail, APRS.fi, printable reports).
//
//   exportEventData         -> POST /api/functions/exportEventData
//   importEventData         -> POST /api/functions/importEventData
//   sendICSEmail            -> POST /api/functions/sendICSEmail      (SMTP instead of Brevo)
//   aprsFiTracker           -> POST /api/functions/aprsFiTracker  + cron every 5 minutes
//   generatePrintableReport -> GET  /api/functions/generatePrintableReport?eventId=&reportType=
//   nightlyCleanup          -> obsolete: events->children are now FK cascade deletes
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

// -------------------------------------------------------------- exportEventData

const EXPORT_MAP = [
  // [payload key, collection]
  ["stations", "aide_stations"],
  ["operators", "operators"],
  ["assignments", "assignments"],
  ["frequencies", "frequencies"],
  ["logs", "event_logs"],
  ["resource_requests", "resource_requests"],
  ["participants", "participants"],
  ["participant_updates", "participant_status_updates"],
  ["documents", "event_documents"],
  ["overlays", "event_overlays"],
];

function strip(o) {
  const r = Object.assign({}, o);
  delete r.id; delete r.created_date; delete r.updated_date; delete r.created_by;
  return r;
}

function exportEventData(e) {
  const eventId = body(e).eventId;
  if (!eventId) return err(e, 400, "eventId is required");
  if (!canAccess(e, eventId)) return err(e, 403, "Forbidden");
  let ev;
  try { ev = plain($app.findRecordById("events", eventId)); } catch (_) { return err(e, 404, "Event not found"); }

  const payload = {
    _meta: {
      exported_at: new Date().toISOString(),
      exported_by: authLabel(e),
      ecs_version: "1.0",
      event_id: eventId,
      event_name: ev.name,
    },
    event: strip(ev),
  };
  EXPORT_MAP.forEach(([key, col]) => {
    payload[key] = byEvent(col, eventId).map(strip);
  });
  // `documents.file` (PocketBase file field) is not portable; file_url/name are kept.
  payload.documents = payload.documents.map((d) => { delete d.file; return d; });
  return e.json(200, payload);
}

// -------------------------------------------------------------- importEventData

function importEventData(e) {
  const b = body(e);
  const eventId = b.eventId;
  const data = b.data;
  if (!eventId) return err(e, 400, "eventId is required");
  if (!data || typeof data !== "object") return err(e, 400, "data payload is required");
  if (!canAccess(e, eventId)) return err(e, 403, "Forbidden");
  try { $app.findRecordById("events", eventId); } catch (_) { return err(e, 404, "Event not found"); }

  const results = {};
  const errors = [];
  EXPORT_MAP.forEach(([key, name]) => {
    const records = data[key];
    if (!Array.isArray(records) || records.length === 0) { results[key] = { created: 0 }; return; }
    try {
      $app.runInTransaction((tx) => {
        const col = tx.findCollectionByNameOrId(name);
        const known = col.fields.fieldNames();
        records.forEach((src) => {
          const rec = new Record(col);
          Object.keys(src).forEach((k) => {
            if (["id", "created_date", "updated_date", "created_by", "event_id", "file", "race_id", "current_stop_id", "stop_id", "stop_fixed", "client_id", "phone_id", "duplicate_of", "batch", "batch_at", "received_at", "device",
              "last_sighting_type", "odd_id", "odd_flag", "missed_gates", "pace_mph", "clock_mile", "clock_start", "in_since", "check_at", "check_by", "check_comment"].concat(name === "participants" ? ["check_status", "check_until"] : []).indexOf(k) !== -1) return;
            if (known.indexOf(k) === -1) return;
            if (src[k] === null || src[k] === undefined) return;
            rec.set(k, src[k]);
          });
          rec.set("event_id", eventId);
          rec.set("created_by", authLabel(e));
          tx.save(rec);
        });
      });
      results[key] = { created: records.length };
    } catch (ex) {
      errors.push({ entity: key, error: String(ex) });
      results[key] = { created: 0, error: String(ex) };
    }
  });
  return e.json(200, { success: errors.length === 0, event_id: eventId, results, errors });
}

// ------------------------------------------------------------------ aprsFiTracker

const APRS_COOLDOWN_MS = 5 * 60 * 1000;

/** The aprs.fi key: set by an admin in the app (Events > Integrations), else the env file's APRS_FI_API_KEY. */
function aprsKey() {
  try {
    const v = $app.findFirstRecordByData("app_config", "key", "aprs_api_key").getString("value").trim();
    if (v) return v;
  } catch (_) { /* not set in the app */ }
  return String($os.getenv("APRS_FI_API_KEY") || "").trim();
}

function aprsFiTracker() {
  const key = aprsKey();
  if (!key) return { status: 200, body: { skipped: true, reason: "No aprs.fi API key set (an admin can add it under Events > Integrations)" } };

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
  const ids = events.map((x) => x.id);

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
    if (!p) return;
    t.rec.set("latitude", p.lat);
    t.rec.set("longitude", p.lng);
    $app.save(t.rec);
    updated++;
  });
  console.log(`[ecs] APRS.fi update complete: ${updated} entities updated.`);
  return { status: 200, body: { message: "APRS.fi tracking update complete", queried: unique.length, found, updated, ...(error ? { error: `APRS.fi error: ${error}` } : {}) } };
}

// ------------------------------------------------------------------ sendICSEmail

function sender() {
  const meta = $app.settings().meta;
  return {
    name: $os.getenv("ECS_MAIL_FROM_NAME") || meta.senderName || brand.who(),
    address: $os.getenv("ECS_MAIL_FROM_ADDRESS") || meta.senderAddress || "no-reply@localhost",
  };
}

/** Send one HTML mail per recipient (no address leakage between operators). */
function sendToAll(recipients, subject, page) {
  const html = require(`${__hooks}/lib/copyright.js`).withCopyright(page);
  if (!$app.settings().smtp.enabled) {
    const msg = "Email is not configured: enable SMTP in the PocketBase admin (Settings > Mail settings).";
    return { sent: 0, recipients: recipients.map((o) => o.email), errors: [{ error: msg }], success: false, error: msg };
  }
  const from = sender();
  const mailer = $app.newMailClient();
  const sentTo = [];
  const errors = [];
  recipients.forEach((op) => {
    try {
      mailer.send(new MailerMessage({
        from: { address: from.address, name: from.name },
        to: [{ address: op.email, name: op.full_name || op.callsign }],
        subject,
        html,
      }));
      sentTo.push(op.email);
    } catch (ex) {
      errors.push({ email: op.email, error: String(ex) });
    }
  });
  return { sent: sentTo.length, recipients: recipients.map((o) => o.email), errors, success: errors.length === 0 };
}

function sendICSEmail(e) {
  const b = body(e);
  const eventId = b.event_id;
  const formType = b.form_type;
  if (!eventId || !formType) return err(e, 400, "Missing event_id or form_type");
  if (!canAccess(e, eventId)) return err(e, 403, "Forbidden");

  let event;
  try { event = plain($app.findRecordById("events", eventId)); } catch (_) { return err(e, 404, "Event not found"); }

  const operators = byEvent("operators", eventId);
  const recipients = operators.filter((o) => o.email);
  const incidentName = event.incident_name || event.name || "Unknown";
  const tz = event.timezone || "America/Phoenix";
  const empty = { success: true, sent: 0, recipients: [], errors: [] };

  if (formType === "BULLETIN") {
    if (recipients.length === 0) return e.json(200, empty);
    const html = icsDocument("ICS213", event, `Sent by ${brand.esc(brand.who())}`, [Object.assign({}, b, { from_name: b.from_name || authLabel(e) })]);
    return e.json(200, sendToAll(recipients, `${incidentName}: [BULLETIN] ${b.subject || "General Message"}`, html));
  }

  const form = require(`${__hooks}/lib/icsForms.js`).ICS.find((f) => f.id === formType && f.mail);
  if (!form) return err(e, 400, "Unknown form_type");
  if (recipients.length === 0) return e.json(200, empty);
  const html = icsDocument(form.id, event, `Sent by ${brand.esc(brand.who())}`);
  return e.json(200, sendToAll(recipients, `${incidentName}: ${form.name}`, html));
}

/** One ICS form of an event (its plain record), as a page. bulletins: only these, instead of all. */
function icsDocument(id, event, note, bulletins) {
  const forms = require(`${__hooks}/lib/icsForms.js`), tz = event.timezone || "America/Phoenix", d = { event: escapeDeep(event) };
  ["aide_stations", "assignments", "operators", "frequencies", "resource_requests", "participants"].forEach((c) => { d[c] = escapeDeep(byEvent(c, event.id)); });
  d.messages = escapeDeep(byEvent("event_logs", event.id).filter((m) => m.type === "communication"));
  d.bulletins = (bulletins || byEvent("bulletins", event.id)).map((b) => Object.assign(escapeDeep(b), { message: String(b.message || "") }));      // written with the rich text editor
  const f = { at: (x) => tzlib.fmtShort(x, tz), full: (x) => tzlib.fmtYear(x, tz), zone: tzlib.zoneName(new Date(), tz) };
  return forms.paperDocument(`${forms.ICS.find((x) => x.id === id).name}: ${d.event.name}`, forms.icsForm(id, d, f, note).join(""));
}

// ------------------------------------------------------------ generatePrintableReport

const REPORT_TYPES = "1=ICS201, 2=ICS204, 3=ICS205A, 4=ICS213, 5=ICS309, 6=ResourceRequests, 7=BibReport, 8=OfflineSnapshot, 9=FullEventReport";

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
  let eventId; let reportType; let key;
  if (e.request.method === "GET") {
    const q = e.request.url.query();
    eventId = q.get("eventId") || q.get("eventid");
    reportType = q.get("reportType") || q.get("reportid");
    key = q.get("key");
  } else {
    const b = body(e);
    eventId = b.eventId; reportType = b.reportType; key = b.key;
  }
  if (!eventId || !reportType) return err(e, 400, "Missing required fields: eventId and reportType");

  // Same answer for an unknown event and a wrong key, so the link cannot be used to probe for events.
  const DENIED = "This report link is not valid. Copy a new one from API Interface in the app.";
  let rec;
  try { rec = $app.findRecordById("events", eventId); } catch (_) { return err(e, 403, DENIED); }
  const want = rec.getString("report_key");
  const keyOk = !!want && $security.equal(String(key || ""), want);
  if (!keyOk && !canAccess(e, eventId)) return err(e, 403, DENIED);
  const event = escapeDeep(plain(rec));

  const R = require(`${__hooks}/lib/reports.js`);
  const allLogs = escapeDeep(byEvent("event_logs", eventId, "-created_date"));
  const stations = escapeDeep(byEvent("aide_stations", eventId));
  const assignments = escapeDeep(byEvent("assignments", eventId));
  const frequencies = escapeDeep(byEvent("frequencies", eventId));
  const operators = escapeDeep(byEvent("operators", eventId));
  const participants = escapeDeep(byEvent("participants", eventId));
  const bibUpdates = escapeDeep(byEvent("participant_status_updates", eventId));
  const resourceRequests = escapeDeep(byEvent("resource_requests", eventId));
  const messages = allLogs.filter((m) => m.type === "communication");

  let html;
  switch (String(reportType)) {
    case "1": case "2": case "3": case "4": case "5": case "6":
      html = icsDocument(["ICS201", "ICS204", "ICS205A", "ICS213", "ICS309", "ICS213RR"][reportType - 1], plain(rec)); break;
    case "7": html = R.buildBibReportHtml({ event, participants, bibUpdates }); break;
    case "8": html = R.buildOfflineSnapshotHtml({ event, messages, stations, assignments, frequencies, operators }); break;
    case "9": html = R.buildFullReportHtml({ event, messages, allLogs, stations, assignments, frequencies, operators, resourceRequests, participants, bibUpdates }); break;
    default: return err(e, 400, `Unknown reportType: "${reportType}". Valid options: ${REPORT_TYPES}`);
  }
  // Reports interpolate stored text — forbid scripts outright (defence in depth).
  e.response.header().set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; font-src data:");
  e.response.header().set("X-Content-Type-Options", "nosniff");
  e.response.header().set("Cache-Control", "no-store");
  return e.html(200, require(`${__hooks}/lib/copyright.js`).withCopyright(html));
}

module.exports = {
  exportEventData, importEventData, sendICSEmail, aprsFiTracker, generatePrintableReport, reportKey,
  canAccess, plain,
};
