// Who is told about what. Each event has a list per kind (events.notify, set by an admin under Events):
//   { lists: { <kind>: { all: true|false, roles: { <role name>: "e" | "t" | "et" }, who: { <operator id>: the same } } }, text: { <kind>: { subject, body } } }
//
// Radio messages and resource requests are looked at when they are saved, also when they come from a phone that was
// offline or back from the backup server. What is to go out is put in notify_queue and sent within a minute. Once per
// entry, person and channel, whatever happens to the entry later. Nothing goes out about something more than an hour old.
// Bulletins and ICS forms are e-mailed at once (lib/functions.js); only their texts go through the queue.

const notify = require(`${__hooks}/lib/notify.js`), tzlib = require(`${__hooks}/lib/tz.js`), brand = require(`${__hooks}/lib/branding.js`);
const OLD_MS = 60 * 60000, STUCK_MS = 10 * 60000;

const LINES = "{priority} {type}\nStation: {station}\nFrom: {from}\nTime: {time}\n\n{message}\n\nOpen in ECS: {link}", SUBJECT = "{event}: {priority} {type} {station}";
// the order is the order of preference for the words, when an entry is of several kinds
const KINDS = [
  { id: "emergency", title: "Anything marked Emergency", about: "Radio messages and resource requests with the priority Emergency.", all: false, subject: SUBJECT, body: LINES },
  { id: "medical", title: "Medical", about: "Radio messages and resource requests of the type Medical.", all: false, subject: SUBJECT, body: LINES },
  { id: "request", title: "Resource requests", about: "Every new resource request, medical ones too.", all: false, subject: SUBJECT, body: LINES },
  { id: "bulletin", title: "Bulletins", about: "When a bulletin is issued.", all: true, subject: "{event}: [BULLETIN] {subject}", body: "{message}\n\nOpen in ECS: {link}" },
  { id: "reports", title: "Reports and forms", about: "ICS forms mailed from Paper Forms.", all: true, subject: "{event}: {type}", body: "{message}", noText: true },
];
const kind = (id) => KINDS.find((k) => k.id === id);

function settings(event) {
  try { return JSON.parse(event.getString("notify") || "null") || {}; } catch (_) { return {}; }
}

/** The roles somebody holds: on the operator, and on their shifts that are not over or cancelled. */
function rolesOf(op, shifts) {
  const call = op.getString("callsign").trim().toUpperCase();
  const own = shifts.filter((a) => call && a.getString("operator_callsign").trim().toUpperCase() === call && ["Cancelled", "Completed"].indexOf(a.getString("status")) < 0);
  return [op.getString("role")].concat(own.map((a) => a.getString("role"))).filter(Boolean);
}

/** [{ op, e, t }] for these kinds together, each person once, however many ways they are on them. all: every operator, by e-mail. */
function people(app, event, ids) {
  const lists = settings(event).lists || {}, ops = app.findRecordsByFilter("operators", "event_id = {:e}", "", 0, 0, { e: event.id }), out = {};
  const shifts = app.findRecordsByFilter("assignments", "event_id = {:e}", "", 0, 0, { e: event.id });
  ids.forEach((id) => {
    const rule = lists[id] || {}, all = rule.all === undefined ? kind(id).all : !!rule.all;
    ops.forEach((op) => {
      const how = all ? "e" : [(rule.who || {})[op.id]].concat(rolesOf(op, shifts).map((r) => (rule.roles || {})[r])).filter(Boolean).join("");
      if (!how) return;
      const p = (out[op.id] = out[op.id] || { op, e: false, t: false });
      p.e = p.e || how.indexOf("e") >= 0;
      p.t = p.t || (how.indexOf("t") >= 0 && !kind(id).noText);
    });
  });
  return Object.keys(out).map((k) => out[k]);
}

/** The words of one kind, with the variables filled in. { subject, before, after, whole }: before and after {message}. */
function words(event, id, vars) {
  const own = (settings(event).text || {})[id] || {}, k = kind(id);
  const body = String(own.body || "").trim() ? String(own.body) : k.body;
  const fill = (s) => s.replace(/\{([a-z]+)\}/g, (m, v) => (v !== "message" && Object.prototype.hasOwnProperty.call(vars, v) ? String(vars[v] || "") : m));
  // a line such as "Station: {station}" goes when there is nothing to put in it
  const lines = (s) => s.split("\n").filter((l) => !(/\{[a-z]+\}/.test(l) && !/\{message\}/.test(l) && /:\s*$/.test(fill(l)))).map(fill).join("\n");
  const parts = body.split("{message}");
  return {
    subject: fill(String(own.subject || "").trim() || k.subject).replace(/\s+/g, " ").trim(),
    before: lines(parts[0]), after: lines(parts.slice(1).join("{message}")), whole: parts.length > 1,
  };
}
/** Text as HTML. link: the one address in it that becomes clickable (what people typed stays as it is). */
function htmlOf(s, link) {
  const html = brand.esc(s).replace(/\n/g, "<br>");
  return link ? html.split(brand.esc(link)).join(`<a href="${brand.esc(link)}">${brand.esc(link)}</a>`) : html;
}

/** The address of an entry in ECS: the public one of this server, or else the one the lists were set up from. "" when neither is known. */
function linkTo(event, page, params, origin) {
  const here = (u) => /^https?:\/\/[^\s"'<>]+$/.test(u) && !/\/\/(localhost|127\.)/.test(u);
  const base = [String($app.settings().meta.appURL || ""), String(settings(event).site || ""), String(origin || "")].filter(here)[0];
  if (!base) return "";
  const query = Object.keys(params).filter((k) => params[k]).map((k) => `${k}=${encodeURIComponent(params[k])}`).join("&");
  return `${base.replace(/\/+$/, "")}/${page}?${query}`;
}

// ------------------------------------------------------------- the queue

function queue(app, row) {
  try { app.findFirstRecordByFilter("notify_queue", "key = {:k}", { k: row.key }); return false; } catch (_) { /* not yet */ }
  const r = new Record(app.findCollectionByNameOrId("notify_queue"));
  Object.keys(row).forEach((k) => r.set(k, row[k]));
  app.save(r);
  return true;
}

/** One alert for each person and channel of these. what: id of the entry. text, html: the whole alert. */
function add(app, event, who, what, subject, text, html, late, link) {
  // a long text is cut short, but not the address in it
  const short = text.length <= 900 ? text : link && text.indexOf(link) >= 0 ? `${text.split(link).join("").slice(0, 899 - link.length)}\n${link}` : text.slice(0, 900);
  const at = new Date().toISOString(), base = { event_id: event.id, at, status: late ? "late" : "waiting", error: late ? "More than an hour old when it arrived." : "" };
  who.forEach((p) => {
    const name = p.op.getString("full_name") || p.op.getString("callsign"), email = p.op.getString("email").trim(), number = notify.toNumber(p.op.getString("phone"));
    if (p.e && email && html !== null) queue(app, Object.assign({ key: `${what}:email:${email.toLowerCase()}`, channel: "email", to: email, name, subject, body: html }, base));
    if (p.t && number) queue(app, Object.assign({ key: `${what}:sms:${number}`, channel: "sms", to: number, name, subject, body: short }, base));
  });
}

/** A backup server only reads along: the main server does the telling. */
function isBackup(app) {
  try { app.findFirstRecordByFilter("backup_settings", "key = 'source'"); return true; } catch (_) { return false; }
}

/** A radio message or resource request was saved. Queues what has to go out about it. */
function consider(app, rec) {
  if (isBackup(app)) return;
  const request = rec.collection().name === "resource_requests";
  if (!request && rec.getString("type") !== "communication") return;          // lines ECS writes itself
  if (request && rec.getString("status") === "Cancelled") return;
  const priority = rec.getString("priority"), type = rec.getString(request ? "type" : "message_type");
  const ids = [priority === "Emergency" && "emergency", type === "Medical" && "medical", request && "request"].filter(Boolean);
  if (!ids.length) return;
  const event = app.findRecordById("events", rec.getString("event_id"));
  const who = people(app, event, ids);
  if (!who.length) return;
  const said = Date.parse(String((request && rec.getString("made_at")) || rec.getString("created_date")).replace(" ", "T")) || Date.now();
  const station = rec.getString(request ? "station_name" : "from_station");
  const message = request
    ? [`${rec.getString("item")}${rec.getFloat("quantity") ? ` (${rec.getFloat("quantity")} ${rec.getString("unit")})` : ""}`, rec.getString("notes"), rec.getString("duplicate_of") && "This may be the same as an earlier request."].filter(Boolean).join("\n")
    : rec.getString("content");
  // the words of the first kind that somebody on its list gets
  const first = ids.find((id) => people(app, event, [id]).length);
  const link = linkTo(event, request ? "ResourceRequests" : "Communications", { event: event.id, item: rec.id });
  const w = words(event, first, {
    link,
    event: event.getString("incident_name") || event.getString("name"), type: request ? `${type} request` : `${type || "General"} message`, priority, station,
    from: request ? rec.getString("requested_by") : rec.getString("from_callsign") || station, to: request ? "" : rec.getString("to_station"),
    time: tzlib.fmtShort(new Date(said).toISOString(), event.getString("timezone") || "America/Phoenix"), subject: "", number: "",
  });
  const text = (w.before + (w.whole ? message : "") + w.after).trim();
  const html = require(`${__hooks}/lib/copyright.js`).withCopyright(`<p>${htmlOf(text, link)}</p>`);
  add(app, event, who, rec.id, w.subject, text, html, Date.now() - said > OLD_MS, link);
}

/** Send what is waiting. Called every minute. */
function send() {
  const now = Date.now(), iso = () => new Date().toISOString();
  const mark = (r, status, error) => { r.set("status", status); r.set("error", String(error || "").slice(0, 500)); if (status === "sent") r.set("sent_at", iso()); $app.save(r); };
  // the server stopped while sending: whether it went out is not known, so it is not sent again
  $app.findRecordsByFilter("notify_queue", "status = 'sending' && sent_at < {:t}", "", 0, 0, { t: new Date(now - STUCK_MS).toISOString() })
    .forEach((r) => mark(r, "failed", "The server stopped while sending it."));
  const cfg = notify.stored(), channels = {}, stop = {};
  $app.findRecordsByFilter("notify_queue", "status = 'waiting'", "at", 200, 0).forEach((row) => {
    const name = row.getString("channel"), c = (channels[name] = channels[name] || notify.channel(name, cfg));
    let r = null;
    // taken in one step, so that two rounds at once cannot both send it
    $app.runInTransaction((tx) => {
      const x = tx.findRecordById("notify_queue", row.id);
      if (x.getString("status") !== "waiting") return;
      if (now - Date.parse(x.getString("at")) > OLD_MS) { x.set("status", "late"); if (!x.getString("error")) x.set("error", "Could not be sent within an hour."); tx.save(x); return; }
      if (c.problem || stop[name]) { x.set("error", c.problem || stop[name]); tx.save(x); return; }
      x.set("status", "sending"); x.set("sent_at", iso()); tx.save(x);
      r = x;
    });
    if (!r) return;
    try {
      if (name === "email") c.send({ address: r.getString("to"), name: r.getString("name") }, r.getString("subject"), r.getString("body"));
      else c.send(r.getString("to"), r.getString("body"));
      mark(r, "sent", "");
    } catch (ex) {
      const why = String((ex.value && ex.value.message) || ex.message || ex), later = ex.later || (ex.value && ex.value.later);
      if (later) stop[name] = why;          // certainly not sent, and the next would not be either: try again in a minute
      mark(r, later ? "waiting" : "failed", why);
    }
  });
  $app.findRecordsByFilter("notify_queue", "at < {:t}", "", 500, 0, { t: new Date(now - 60 * 24 * 3600000).toISOString() }).forEach((r) => $app.delete(r));
}

/** GET /api/ecs/alerts?eventId= (admins): the kinds, and the last that went out or did not. */
function view(e) {
  const eventId = String(e.request.url.query().get("eventId") || "");
  const recent = $app.findRecordsByFilter("notify_queue", "event_id = {:e}", "-at", 30, 0, { e: eventId })
    .map((r) => ({ at: r.getString("at"), channel: r.getString("channel"), name: r.getString("name"), subject: r.getString("subject"), status: r.getString("status"), error: r.getString("error") }));
  return e.json(200, { kinds: KINDS.map((k) => ({ id: k.id, title: k.title, about: k.about, all: k.all, subject: k.subject, body: k.body, noText: !!k.noText })), recent });
}

module.exports = { linkTo, people, words, htmlOf, add, consider, send, view };
