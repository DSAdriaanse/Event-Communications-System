// What was changed or deleted afterwards in the log, the bib entries and the resource requests. Kept in "changes", which only
// this file writes and only admins read. Everybody on an event shares one login, so "who" is the callsign the browser says it has.

const SKIP = ["updated_date", "created_date", "created_by", "client_id"];
const ACK = ["acknowledged", "acknowledged_by"];      // says itself who and when it was

const callsign = (e) => String((e.requestInfo().headers || {}).x_ecs_callsign || "").replace(/[^A-Za-z0-9\/ -]/g, "").slice(0, 40);

function plain(record) {
  const out = {};
  record.collection().fields.fieldNames().forEach((f) => { if (SKIP.indexOf(f) < 0 && f !== "id") out[f] = record.get(f); });
  return out;
}

/** Around e.next() of a record request. action: "update" | "delete". */
function keep(e, action) {
  if (e.hasSuperuserAuth()) { e.next(); return; }
  const rec = e.record, before = plain(action === "update" ? rec.original() : rec);
  let after = null;
  if (action === "update") {
    after = {};
    const now = plain(rec);
    Object.keys(now).forEach((k) => { if (String(now[k]) === String(before[k])) delete before[k]; else after[k] = now[k]; });
  }
  e.next();
  if (action === "update" && Object.keys(after).every((k) => ACK.indexOf(k) >= 0)) return;
  // the answer has gone out by now, so an error here would vanish: log it
  try { write(e, rec, action, before, after); } catch (err) { console.log("[ecs] change not recorded:", rec.collection().name, rec.id, String(err)); }
}

function write(e, rec, action, before, after) {
  const c = new Record(e.app.findCollectionByNameOrId("changes"));
  c.set("event_id", rec.getString("event_id"));
  c.set("collection", rec.collection().name);
  c.set("record_id", rec.id);
  c.set("action", action);
  c.set("before", before);
  c.set("after", after);
  c.set("by", callsign(e));
  c.set("login", e.auth ? e.auth.getString("label") : "");
  c.set("at", new Date().toISOString());
  e.app.save(c);
}

/** Whoever changes the status of a request has seen it. */
function seen(e) {
  const r = e.record;
  if (r.getBool("acknowledged") || r.getString("status") === r.original().getString("status")) return;
  r.set("acknowledged", true); r.set("acknowledged_by", callsign(e));
}

/** A new resource request goes in the event log, whichever page it came from. */
function logRequest(e) {
  e.next();
  if (e.hasSuperuserAuth()) return;
  logNewRequest(e.app, e.auth ? e.auth.getString("label") : "", e.record);
}

function logNewRequest(app, label, r, extra) {
  const parts = [`[Resource Request] NEW: ${r.getString("type")} \u2014 ${r.getString("item")}`];
  if (r.getFloat("quantity")) parts.push(`Qty: ${r.getFloat("quantity")} ${r.getString("unit")}`.trim());
  if (r.getString("station_name")) parts.push(`Station: ${r.getString("station_name")}`);
  if (r.getString("requested_by")) parts.push(`Requested by: ${r.getString("requested_by")}`);
  if (r.getString("made_at")) {
    const ev = app.findRecordById("events", r.getString("event_id"));
    parts.push(`Made: ${require(`${__hooks}/lib/tz.js`).fmtTz(r.getString("made_at"), ev.getString("timezone") || "America/Phoenix")}`);
  }
  if (r.getString("notes")) parts.push(`Notes: ${r.getString("notes")}`);
  if (r.getString("relay_code")) parts.push(`Sheet: ${r.getString("relay_code")}`);
  if (r.getString("form_code")) parts.push(`Form: ${r.getString("form_code")}`);
  if (extra) parts.push(extra);
  const log = new Record(app.findCollectionByNameOrId("event_logs"));
  log.set("event_id", r.getString("event_id"));
  log.set("type", "system_event");
  log.set("message_type", "Resource Request");
  log.set("priority", { Emergency: "Emergency", Urgent: "Priority" }[r.getString("priority")] || "Routine");
  log.set("content", parts.join(" | "));
  log.set("from_callsign", r.getString("requested_by"));
  log.set("from_station", r.getString("station_name"));
  log.set("created_by", label);
  app.save(log);
}

/** The briefing and the ConOps text: a save that did not start from the stored text is refused. */
function checkText(e) {
  const body = e.requestInfo().body || {};
  ["discussion", "conops_comms"].forEach((f) => {
    if (body[f] === undefined || body[`base_${f}`] === undefined) return;
    if (e.record.original().getString(f) !== String(body[`base_${f}`])) throw new ApiError(409, "Somebody else changed this text.");
  });
  e.next();
}

module.exports = { callsign, keep, seen, write, plain, logRequest, logNewRequest, checkText };
