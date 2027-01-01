// What happened at a station or at net control, sent by a browser that may have been offline since: log messages, notes, resource
// requests and finished NCO tasks. (Bibs and bib checks: lib/tracking.js.) Everything keeps the time it happened, and has an id
// made by the browser, so sending it again does not record it twice.
//
// While a station is offline its list is read over the radio and typed in on Station Data Entry as one form, with the code on the phone's
// sheet. So when the phone's own copies arrive, they find that form here. A request that was on the same sheet, with the same type
// and the same time or words, is joined with it. One that only looks the same is kept and marked, and a person decides.

const MIN = 60 * 1000;
const LATE_MS = 2 * MIN;             // from here on it counts as received later than it happened
const BATCH_LATE_MS = 10 * MIN;      // from here on the station was offline and is catching up
const BATCH_GAP_MS = 10 * MIN;       // nothing for this long: the next one is a new catch-up
const ALIKE_MS = 120 * MIN;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";       // no I and O, which are read as 1 and 0
const RANK = { Routine: 0, Urgent: 1, Emergency: 2 };

const iso = (ms) => new Date(ms).toISOString();
const time = (r, f) => Date.parse(r.getString(f).replace(" ", "T")) || 0;
const madeAt = (r) => time(r, "made_at") || time(r, "created_date");
const flat = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const plainText = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]+/g, " ").trim();
const clock = (tx, eventId, ms) => require(`${__hooks}/lib/tz.js`).fmtTz(iso(ms), tx.findRecordById("events", eventId).getString("timezone") || "America/Phoenix");
const find = (app, col, id) => { try { return id ? app.findRecordById(col, id) : null; } catch (_) { return null; } };

function log(tx, eventId, label, values) {
  const r = new Record(tx.findCollectionByNameOrId("event_logs"));
  r.set("event_id", eventId); r.set("type", "system_event"); r.set("priority", "Routine"); r.set("message_type", "General"); r.set("created_by", label);
  Object.keys(values).forEach((k) => r.set(k, values[k]));
  tx.save(r);
  return r;
}

/** One log entry per station that counts what comes in after it was offline, instead of a surprise in many places. kind: "bibs" | "requests" | "messages"; held: how long it waited on the device (ms), if that is not since at; what: "here" (it was here already) or "review" */
function catchUp(tx, eventId, station, kind, at, label, held, what) {
  const now = Date.now();
  if (!station || (held === undefined ? now - at : held) < BATCH_LATE_MS) return;
  let rec = tx.findRecordsByFilter("event_logs", "event_id = {:e} && from_station = {:s} && batch_at >= {:t}", "-batch_at", 1, 0, { e: eventId, s: station, t: iso(now - BATCH_GAP_MS) })[0];
  let b = {};
  if (rec) try { b = JSON.parse(rec.getString("batch")) || {}; } catch (_) { /* start again */ }
  b[kind] = (b[kind] || 0) + 1; if (what) b[what] = (b[what] || 0) + 1; b.from = Math.min(b.from || at, at); b.to = Math.max(b.to || at, at);
  const n = [["bibs", "bib entry", "bib entries"], ["requests", "request", "requests"], ["messages", "message", "messages"]].filter(([k]) => b[k]).map(([k, one, many]) => `${b[k]} ${b[k] === 1 ? one : many}`).join(", ");
  const content = `[Catching up] ${station} is back online. Received: ${n}, from ${clock(tx, eventId, b.from)}${b.to - b.from > MIN ? ` to ${clock(tx, eventId, b.to)}` : ""}.${b.here ? ` Here already: ${b.here}.` : ""}${b.review ? ` To review: ${b.review}.` : ""}`;
  if (!rec) rec = log(tx, eventId, label, { content, from_station: station });
  rec.set("content", content); rec.set("batch", b); rec.set("batch_at", iso(now));
  tx.save(rec);
}

/** c.quiet: the line was here before (lib/merge.js). */
const tell = (c) => (c.quiet ? () => {} : catchUp);

// ---- sheet codes

/** POST /api/ecs/relay-prefix { eventId, stationId, device } -> { prefix: "CB-A" }. The same phone at the same station keeps its prefix. */
function relayPrefix(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || ""), device = String(b.device || "").slice(0, 64);
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const station = find($app, "aide_stations", String(b.stationId || ""));
  if (!station || station.getString("event_id") !== eventId || !device) throw new BadRequestError("Choose a station of this event.");
  let prefix = "";
  $app.runInTransaction((tx) => {
    const own = tx.findRecordsByFilter("relay_phones", "event_id = {:e} && station_id = {:s} && device = {:d}", "", 1, 0, { e: eventId, s: station.id, d: device })[0];
    if (own) { prefix = own.getString("prefix"); return; }
    const used = tx.findRecordsByFilter("relay_phones", "event_id = {:e}", "", 0, 0, { e: eventId }).map((r) => r.getString("prefix"));
    const base = stationCode(station.getString("station_id"), station.getString("name"));
    for (let n = 0; !prefix; n++) {
      const letters = n < 24 ? LETTERS[n] : LETTERS[Math.floor(n / 24) - 1] + LETTERS[n % 24];
      if (!letters || letters.indexOf("undefined") >= 0) throw new BadRequestError("Too many phones at this station.");
      if (used.indexOf(`${base}-${letters}`) < 0) prefix = `${base}-${letters}`;
    }
    const r = new Record(tx.findCollectionByNameOrId("relay_phones"));
    r.set("event_id", eventId); r.set("station_id", station.id); r.set("device", device); r.set("prefix", prefix);
    tx.save(r);
  });
  return e.json(200, { prefix });
}

/** "AS-01" -> "AS01"; without a short ID the first letters of the name: "Casa Blanca" -> "CB". The same rule is in app/src/lib/relay.js. */
function stationCode(id, name) {
  const short = flat(id);
  if (short && short.length <= 6) return short;
  const words = String(name || "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return ((words.length > 1 ? words.map((w) => w[0]).join("") : words[0] || short).slice(0, 4)) || "X";
}

/** What was heard on the radio, "a7" or "cb a7", as the full code of a phone at this station. Unknown codes stay as they are. */
function fullCode(tx, eventId, station, typed) {
  const code = flat(typed), m = /^(.*[A-Z])(\d{1,4})$/.exec(code);
  if (!m) return code;
  const phones = tx.findRecordsByFilter("relay_phones", "event_id = {:e}", "", 0, 0, { e: eventId });
  const hit = phones.find((p) => flat(p.getString("prefix")) === m[1])
    || phones.find((p) => station && p.getString("station_id") === station.id && p.getString("prefix").split("-").pop() === m[1]);
  return hit ? `${hit.getString("prefix")}${Number(m[2])}` : String(typed).trim().toUpperCase().slice(0, 20);
}

/** The station that net control entered this sheet for, or null. */
function stationOfSheet(tx, eventId, sheet) {
  const f = tx.findRecordsByFilter("relay_forms", "event_id = {:e} && sheet = {:s}", "-at", 1, 0, { e: eventId, s: sheet })[0];
  return f ? tx.findRecordsByFilter("aide_stations", "event_id = {:e} && name = {:n}", "", 1, 0, { e: eventId, n: f.getString("station_name") })[0] || null : null;
}

// ---- requests

/** Put another copy of a request (inc) into the one that is kept. The kept one's text and status win; what only the other knew is added. */
function join(tx, kept, inc) {
  const notes = kept.getString("notes"), more = [];
  if (plainText(inc.item) !== plainText(kept.getString("item"))) more.push(`${inc.via === "radio" ? "By radio" : "On the phone"}: ${inc.item}`);
  if (inc.notes && notes.indexOf(inc.notes) < 0) more.push(inc.notes);
  if (more.length) kept.set("notes", [notes].concat(more).filter(Boolean).join("\n"));
  if (!kept.getString("requested_by")) kept.set("requested_by", inc.requested_by || "");
  if (!kept.getString("station_name") && inc.station_name) kept.set("station_name", inc.station_name);
  if (!kept.getFloat("quantity") && inc.quantity) { kept.set("quantity", inc.quantity); kept.set("unit", inc.unit || ""); }
  if (inc.via !== "radio") kept.set("made_at", iso(inc.at));        // the phone knows the time
  ["relay_code", "form_code"].forEach((f) => { if (!kept.getString(f) && inc[f]) kept.set(f, inc[f]); });
  if (inc.via !== "radio") kept.set("phone_id", [kept.getString("phone_id"), inc.id].filter(Boolean).join(","));
}

const words = (s) => plainText(s).split(" ").filter((w) => w.length > 2 || /\d/.test(w));
/** At least half of the shorter text is also in the other one. */
function alikeText(a, b) {
  const x = words(a), y = words(b), n = x.filter((w) => y.indexOf(w) >= 0).length;
  return n > 0 && n * 2 >= Math.min(x.length, y.length);
}

function request(tx, c) {
  const d = c.data, str = (k, max) => String(d[k] === undefined || d[k] === null ? "" : d[k]).trim().slice(0, max);
  const review = require(`${__hooks}/lib/review.js`);
  const again = c.decided ? null : find(tx, "resource_requests", c.id) || tx.findRecordsByFilter("resource_requests", "event_id = {:e} && phone_id ~ {:p}", "", 1, 0, { e: c.eventId, p: c.id })[0];
  if (again) return { id: again.id, repeated: true };
  // a line of a message that is loaded again, after it was joined with the device's copy or deleted
  const before = c.decided ? null : review.seen(tx, c.eventId, c.id);
  if (before) return { id: before.getString("record_id"), repeated: true };
  const item = str("item", 5000), stationName = str("station_name", 255), type = str("type", 100) || require(`${__hooks}/lib/lists.js`).first("request_type");
  if (!item) throw new BadRequestError("What is needed?");
  const via = c.form ? "radio" : d.via === "phone" ? "phone" : "", late = c.now - c.at > LATE_MS;
  const inc = { id: c.id, via, item, at: c.at, notes: str("notes", 5000), requested_by: str("requested_by", 255), quantity: Number(d.quantity) || 0, unit: str("unit", 100), station_name: stationName, relay_code: c.sheet, form_code: c.form || "" };
  const priority = str("priority", 20) || "Routine", label = c.label;
  const line = { kind: "request", client_id: c.decided ? "" : c.id, via: via || (c.sheet ? "phone" : ""), sheet: c.sheet, form: inc.form_code, key: type, at: c.at, last: !!c.last, data: { type, item, priority, notes: inc.notes, quantity: inc.quantity, unit: inc.unit, station_name: stationName, requested_by: inc.requested_by, at: iso(c.at) } };
  const joinLine = (rec) => { const own = review.lineOf(tx, rec.id, c.form ? "phone" : "radio").line; review.join(tx, own, c.id); review.arrived(tx, c.eventId, { ...line, record_id: rec.id, joined: own ? own.getString("client_id") : "copy" }); };
  const near = (list) => list.sort((x, y) => Math.abs(madeAt(x) - c.at) - Math.abs(madeAt(y) - c.at) || (x.id < y.id ? -1 : 1));

  // read out from this sheet, and typed in by net control
  const read = c.form || !(c.sheet || c.heard) ? [] : near(tx.findRecordsByFilter("resource_requests", "event_id = {:e} && via = 'radio' && phone_id = '' && type = {:t} && ((relay_code != '' && relay_code = {:s}) || (form_code != '' && form_code = {:f}))", "", 0, 0, { e: c.eventId, t: type, s: c.sheet, f: c.heard }));
  // a higher priority than net control has must be seen by a person
  const same = read.filter((r) => (RANK[priority] || 0) <= (RANK[r.getString("priority")] || 0)).filter((r) => alikeText(r.getString("item"), item) || Math.abs(madeAt(r) - c.at) <= MIN)
    .sort((x, y) => alikeText(y.getString("item"), item) - alikeText(x.getString("item"), item))[0];
  if (same) {
    join(tx, same, inc);
    tx.save(same);
    joinLine(same);
    tell(c)(tx, c.eventId, stationName, "requests", c.at, label, undefined, "here");
    return { id: same.id, joined: true };
  }

  // the other way round: the phone got its connection back while net control was still typing this sheet
  const early = c.form && c.sheet ? near(tx.findRecordsByFilter("resource_requests", "event_id = {:e} && via = 'phone' && form_code = '' && relay_code = {:s} && type = {:t}", "", 0, 0, { e: c.eventId, s: c.sheet, t: type }))
    .filter((r) => alikeText(r.getString("item"), item) || Math.abs(madeAt(r) - c.at) <= MIN).sort((x, y) => alikeText(y.getString("item"), item) - alikeText(x.getString("item"), item))[0] : null;
  if (early) {
    join(tx, early, inc);
    if ((RANK[priority] || 0) > (RANK[early.getString("priority")] || 0)) early.set("priority", priority);
    if (early.getString("duplicate_of") && !find(tx, "resource_requests", early.getString("duplicate_of"))) early.set("duplicate_of", "");
    tx.save(early);
    joinLine(early);
    return { id: early.id, joined: true };
  }

  // The same line came the other way, and net control changed its type or deleted it since. A higher priority than net control saw does not wait.
  const first = c.decided || !c.sheet && !c.heard ? null : review.lines(tx, c.eventId, "kind = 'request' && key = {:k} && via = {:v} && ((sheet != '' && sheet = {:s}) || (form != '' && form = {:f}))", { k: type, v: c.form ? "phone" : "radio", s: c.sheet, f: c.form ? "" : c.heard }, c.at)
    .map((l) => ({ l, was: review.json(l, "data"), rec: find(tx, "resource_requests", l.getString("record_id")) }))
    .filter((x) => (!x.rec || x.rec.getString("type") !== type) && (RANK[priority] || 0) <= (RANK[x.was.priority] || 0) && (alikeText(x.was.item, item) || Math.abs(review.ms(x.was.at) - c.at) <= MIN))[0];
  if (first && first.rec) {
    join(tx, first.rec, inc);
    tx.save(first.rec);
    joinLine(first.rec);
    if (via === "phone") tell(c)(tx, c.eventId, stationName, "requests", c.at, label, undefined, "here");
    return { id: first.rec.id, joined: true };
  }
  if (first) {
    const kept = review.arrived(tx, c.eventId, { ...line, joined: first.l.getString("client_id") });
    review.hold(tx, c.eventId, { kind: "request", reason: "deleted", line: first.l, mine: null, theirs: line.data, sheet: c.sheet, form: inc.form_code || first.l.getString("form"), arrivalId: kept.id });
    review.join(tx, first.l, c.id);
    if (via === "phone") tell(c)(tx, c.eventId, stationName, "requests", c.at, label, undefined, "review");
    return { review: true };
  }

  let twin = read[0] || null;
  if (!twin && !c.decided && stationName && (via === "radio" || late)) {
    twin = near(tx.findRecordsByFilter("resource_requests", "event_id = {:e} && station_name = {:s} && type = {:t} && status != 'Cancelled'", "", 0, 0, { e: c.eventId, s: stationName, t: type })
      // not two requests from one sheet or one form: whoever wrote them meant both
      .filter((r) => Math.abs(madeAt(r) - c.at) <= ALIKE_MS && !(c.form && r.getString("form_code") === c.form) && !(c.device && r.getString("device") === c.device)))[0] || null;
  }
  const waited = Math.round((c.now - c.at) / MIN), unsure = !!c.unconfirmed && late;
  const r = new Record(tx.findCollectionByNameOrId("resource_requests"));
  const values = {
    ...(c.decided ? {} : { id: c.id }), event_id: c.eventId, type, item, priority, status: str("status", 20) || "Pending", station_name: stationName, requested_by: inc.requested_by, fulfilled_by: str("fulfilled_by", 255),
    notes: [inc.notes, unsure ? `Waited ${waited} min on the phone. Nobody confirmed that it is still needed.` : ""].filter(Boolean).join("\n"), unit: inc.unit, via, device: c.device, relay_code: c.sheet, form_code: inc.form_code, made_at: late || via === "radio" ? iso(c.at) : "",
    duplicate_of: twin ? twin.id : "", created_by: label,
  };
  Object.keys(values).forEach((k) => r.set(k, values[k]));
  if (inc.quantity) r.set("quantity", inc.quantity);
  tx.save(r);
  review.arrived(tx, c.eventId, { ...line, record_id: r.id });
  require(`${__hooks}/lib/changes.js`).logNewRequest(tx, label, r, twin ? `May be the same as: ${twin.getString("item")}` : "");
  if (via === "phone" && !c.decided) tell(c)(tx, c.eventId, stationName, "requests", c.at, label);
  return { id: r.id, duplicate: twin ? twin.getString("item") : "" };
}

/** Review: a request that net control deleted is needed after all. */
function requestAgain(tx, c) {
  // without the codes, so that it is not joined with something else of that sheet
  const out = request(tx, { eventId: c.eventId, at: c.at, label: c.label, id: "", now: Date.now(), decided: true, sheet: "", form: "", heard: "", device: "", data: { ...c.data, via: "phone" } });
  const r = tx.findRecordById("resource_requests", out.id);
  r.set("relay_code", c.sheet); r.set("form_code", c.form);
  tx.save(r);
  return out;
}

/** POST /api/ecs/reconcile { id, same }: a person says whether a marked request is the same as the other one. */
function reconcile(e) {
  const b = e.requestInfo().body || {}, first = find($app, "resource_requests", String(b.id || ""));
  if (!first) throw new NotFoundError("This request is gone.");
  const eventId = first.getString("event_id"), label = e.auth.getString("label");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  $app.runInTransaction((tx) => {
    const r = tx.findRecordById("resource_requests", first.id), kept = find(tx, "resource_requests", r.getString("duplicate_of"));
    if (!r.getString("duplicate_of")) return;                    // somebody else already said so
    r.set("duplicate_of", "");
    if (!b.same) { tx.save(r); return; }
    if (!kept) throw new NotFoundError("The other request is gone.");
    const via = r.getString("via");
    join(tx, kept, { id: r.id, via, relay_code: r.getString("relay_code"), form_code: r.getString("form_code"), item: r.getString("item"), at: via === "radio" ? 0 : madeAt(r), notes: r.getString("notes"), requested_by: r.getString("requested_by"), quantity: r.getFloat("quantity"), unit: r.getString("unit") });
    if ((RANK[r.getString("priority")] || 0) > (RANK[kept.getString("priority")] || 0)) kept.set("priority", r.getString("priority"));
    if (kept.getString("status") === "Pending" && r.getString("status") !== "Cancelled") kept.set("status", r.getString("status"));
    if (!r.getBool("acknowledged")) { kept.set("acknowledged", true); kept.set("acknowledged_by", code((e.requestInfo().headers || {}).x_ecs_callsign)); }
    if (kept.getString("duplicate_of") === r.id) kept.set("duplicate_of", "");
    tx.save(kept);
    tx.findRecordsByFilter("resource_requests", "event_id = {:e} && duplicate_of = {:r}", "", 0, 0, { e: eventId, r: r.id }).forEach((x) => { x.set("duplicate_of", x.id === kept.id ? "" : kept.id); tx.save(x); });
    const changes = require(`${__hooks}/lib/changes.js`);
    changes.write({ app: tx, auth: e.auth, requestInfo: () => e.requestInfo() }, r, "delete", changes.plain(r), null);
    tx.delete(r);
    tx.findRecordsByFilter("arrivals", "record_id = {:r}", "", 0, 0, { r: r.id }).forEach((a) => { a.set("record_id", kept.id); tx.save(a); });
    log(tx, eventId, label, { message_type: "Resource Request", from_station: kept.getString("station_name"), content: `[Resource Request] SAME REQUEST: ${r.getString("item")} joined into ${kept.getString("type")} \u2014 ${kept.getString("item")}` });
  });
  return e.json(200, { ok: true });
}

// ---- log messages, notes, NCO tasks

/** The same rule as isNetControl in app/src/lib/ncoTasks.js, or a position of the type Net Control. */
function fromNetControl(tx, eventId, callsign, stationName, t) {
  const NCO = "Net Control Operator", me = String(callsign || "").trim().toUpperCase(), rows = (col, f, v) => tx.findRecordsByFilter(col, `event_id = {:e} && ${f} = {:v}`, "", 0, 0, { e: eventId, v });
  if (!me) return !!stationName && rows("aide_stations", "name", stationName).some((s) => s.getString("type") === "Net Control");
  if (tx.findRecordById("events", eventId).getString("net_control_callsign").trim().toUpperCase() === me) return true;
  const is = (r, f) => r.getString(f).trim().toUpperCase() === me;
  const shifts = rows("assignments", "role", NCO).filter((a) => is(a, "operator_callsign") && a.getString("status") !== "Cancelled");
  if (!shifts.length) return rows("operators", "role", NCO).some((o) => is(o, "callsign"));
  return shifts.some((a) => a.getString("status") !== "Completed" && !(Date.parse(a.getString("start_time")) > t) && !(Date.parse(a.getString("end_time")) < t));
}
/** Words only, after what sending it as text does to some characters (plain() in app/src/lib/exchange.js). */
const onAir = (s) => plainText(String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/>/g, " over ").replace(/</g, " under ").replace(/\*/g, "x").replace(/[^\x20-\x7e]/g, " "));
/** The copy of this message that came the other way: net control's, or the one of the station's own device. The same sheet, and the same words. */
function otherCopy(tx, c, content) {
  if (!c.sheet && !c.heard) return null;
  const review = require(`${__hooks}/lib/review.js`), same = (l) => onAir(review.json(l, "data").content) === onAir(content);
  return review.lines(tx, c.eventId, "kind = 'log' && via = {:v} && ((sheet != '' && sheet = {:s}) || (form != '' && form = {:f}))", { v: c.form ? "phone" : "radio", s: c.sheet, f: c.form ? "" : c.heard }, c.at)
    .map((line) => ({ line, rec: find(tx, "event_logs", line.getString("record_id")), same: same(line) })).filter((x) => x.rec && (x.same || alikeText(review.json(x.line, "data").content, content)))
    .sort((a, b) => b.same - a.same)[0] || null;
}

/**
 * The same message from the same station in the same minute, without a sheet code that says so: a sheet that was read and saved twice, a
 * text that was sent again under another code, or a code that did not come across. On two forms the words have to be the same. Between
 * radio and device half of them is enough, because nothing of the text is lost when they are joined.
 */
function sameMessage(tx, c, content, stationName) {
  if (!stationName || !(c.form || c.sheet || c.now - c.at > LATE_MS)) return null;
  const review = require(`${__hooks}/lib/review.js`), day = (t) => iso(t).replace("T", " ");
  return tx.findRecordsByFilter("event_logs", "event_id = {:e} && type = 'communication' && from_station = {:s} && created_date >= {:a} && created_date <= {:b}", "", 0, 0, { e: c.eventId, s: stationName, a: day(c.at - MIN), b: day(c.at + MIN) })
    .filter((r) => r.id !== c.id && (c.form ? r.getString("form_code") !== c.form : !!r.getString("form_code")))
    .map((rec) => { const by = (v) => review.lineOf(tx, rec.id, v), mine = by(c.form ? "radio" : "phone"), line = by(c.form ? "phone" : "radio").line || null; return { rec, line, twice: !!mine.line || mine.gone, same: onAir(rec.getString("content")) === onAir(content) }; })
    .filter((x) => x.same || (!x.twice && alikeText(x.rec.getString("content"), content))).sort((a, b) => b.same - a.same)[0] || null;
}

function message(tx, c) {
  const again = find(tx, "event_logs", c.id), seen = again ? null : require(`${__hooks}/lib/review.js`).seen(tx, c.eventId, c.id);
  if (again || seen) return { id: again ? again.id : seen.getString("record_id"), repeated: true };          // also when it was joined with the other copy, or deleted since
  const d = c.data, content = String(d.content || "").trim(), type = d.type === "note" ? "note" : "communication";
  if (!content) throw new BadRequestError("The message is empty.");
  const review = require(`${__hooks}/lib/review.js`), other = type === "communication" ? otherCopy(tx, c, content) || sameMessage(tx, c, content, String(d.from_station || "")) : null;
  const arrived = (recordId) => { if (type === "communication") review.arrived(tx, c.eventId, { kind: "log", client_id: c.id, via: c.form ? "radio" : c.sheet ? "phone" : "", sheet: c.sheet, form: c.form || "", at: c.at, data: { content }, record_id: recordId, joined: !other ? "" : other.line ? other.line.getString("client_id") : "copy", last: !!c.last }); };
  if (other) {
    // one message in the log, whichever came first: with the station's time and words, and what net control made of it
    const { rec } = other, now = rec.getString("content");
    if (c.form) { if (!rec.getString("form_code")) rec.set("form_code", c.form); }
    else {
      rec.set("created_date", iso(c.at));
      if (onAir(now) === onAir(content)) rec.set("content", content); else if (now.indexOf(content) < 0) rec.set("content", `${now}\n(As the station sent it: ${content})`);
      ["from_callsign", "from_station"].forEach((k) => { if (!rec.getString(k) && d[k]) rec.set(k, String(d[k]).slice(0, 255)); });
    }
    tx.save(rec);
    review.join(tx, other.line, c.id);
    arrived(rec.id);
    if (!c.form) tell(c)(tx, c.eventId, rec.getString("from_station"), "messages", c.at, c.label, undefined, "here");
    return { id: rec.id, joined: true };
  }
  const v = { id: c.id, type, content: c.relayed ? `${content}\n(Also read out over the radio, ${clock(tx, c.eventId, c.relayed)}${c.heard ? `, form ${c.heard}` : ""})` : content, created_date: iso(c.at), received_at: c.now - c.at > LATE_MS ? iso(c.now) : "" };
  ["from_callsign", "from_station", "to_station", "priority", "message_type", "acknowledged_by"].forEach((k) => { if (d[k]) v[k] = String(d[k]).slice(0, 255); });
  if (d.acknowledged) v.acknowledged = true;
  if (c.form) v.form_code = c.form;
  // net control does not have to acknowledge its own messages
  if (type === "communication" && !v.acknowledged && !tx.findRecordById("events", c.eventId).getBool("nco_needs_ack") && fromNetControl(tx, c.eventId, v.from_callsign, v.from_station, c.at)) { v.acknowledged = true; v.acknowledged_by = v.from_callsign || v.from_station; }
  log(tx, c.eventId, c.label, v);
  arrived(c.id);
  if (type === "communication" && !c.form) tell(c)(tx, c.eventId, v.from_station, "messages", c.at, c.label);
  return { id: c.id };
}

function task(tx, c) {
  if (find(tx, "event_logs", c.id)) return { repeated: true };
  const t = find(tx, "nco_tasks", String(c.data.taskId || "")), slot = Date.parse(c.data.slot);
  if (!t || t.getString("event_id") !== c.eventId) throw new BadRequestError("This task is not in the event anymore.");
  if (isNaN(slot) || slot > c.at + 25 * 60 * MIN) throw new BadRequestError("The time of the task is not valid.");
  const done = Date.parse(t.getString("done_slot")) || 0;
  if (done === slot) return { already: true, by: t.getString("done_by") };
  if (done < slot) { t.set("done_slot", iso(slot)); t.set("done_at", iso(c.at)); t.set("done_by", c.callsign); tx.save(t); }
  const name = t.getString("label");
  log(tx, c.eventId, c.label, { id: c.id, type: "task_completion", task_id: t.id, task_label: name, content: String(c.data.note || "").trim().slice(0, 5000) || name, from_callsign: c.callsign, created_date: iso(c.at), received_at: c.now - c.at > LATE_MS ? iso(c.now) : "" });
  return { ok: true };
}

/** A station has a bulletin. Said twice, also in another way, the earliest one counts, whichever came here first. */
function told(tx, eventId, bulletinId, stationId, how, by, at) {
  const b = find(tx, "bulletins", bulletinId), s = find(tx, "aide_stations", stationId);
  if (!b || !s || b.getString("event_id") !== eventId || s.getString("event_id") !== eventId) return null;
  const old = tx.findRecordsByFilter("bulletin_acks", "bulletin_id = {:b} && station_id = {:s}", "", 1, 0, { b: b.id, s: s.id })[0];
  if (old && Date.parse(old.getString("at")) <= at) return old;
  const r = old || new Record(tx.findCollectionByNameOrId("bulletin_acks")), v = { id: $security.md5(`${b.id}|${s.id}`).slice(0, 15), event_id: eventId, bulletin_id: b.id, station_id: s.id, how, by, at: iso(at) };
  Object.keys(v).forEach((k) => r.set(k, v[k]));
  tx.save(r);
  return r;
}
function ack(tx, c) {
  const r = told(tx, c.eventId, String(c.data.bulletinId || ""), String(c.data.stationId || ""), c.data.how === "voice" ? "voice" : "device", c.callsign, c.at);
  if (!r) throw new BadRequestError("This bulletin or station is not in the event anymore.");
  return { id: r.id };
}
/** The station says which update it has: then it has the bulletins that were in it. */
function toldByText(tx, eventId, station, number, by, at) {
  const u = number > 0 && tx.findRecordsByFilter("station_updates", "station_id = {:s} && number = {:n}", "", 1, 0, { s: station.id, n: number })[0];
  if (!u) return;
  let state = {};
  try { state = JSON.parse(u.getString("state")) || {}; } catch (_) { /* nothing in it */ }
  (Array.isArray(state.bulletins) ? state.bulletins : []).forEach((id) => told(tx, eventId, String(id), station.id, "text", by, at));
}

/** POST /api/ecs/entry { kind: "request" | "log" | "task" | "ack", clientId, eventId, at, callsign?, relayed?, unconfirmed?, sheet?, last?, form?, device?, data } */
const code = (v) => String(v || "").trim().toUpperCase().slice(0, 20);

function entry(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || ""), now = Date.now(), at = Date.parse(b.at);
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  if (!find($app, "events", eventId)) throw new NotFoundError("Event not found.");
  if (!/^[a-z0-9]{15,64}$/.test(String(b.clientId || ""))) throw new BadRequestError("The entry has no valid id.");
  if (isNaN(at)) throw new BadRequestError("The time is not valid.");
  if (at > now + 5 * MIN) throw new BadRequestError("The time is in the future. Check the clock on this device.");
  if (at < now - 14 * 24 * 60 * MIN) throw new BadRequestError("This is more than two weeks old.");
  const make = { request, log: message, task, ack }[String(b.kind)];
  if (!make) throw new BadRequestError("Unknown kind of entry.");
  const c = { id: b.clientId.slice(0, 15), eventId, now, at, callsign: String(b.callsign || "").trim().slice(0, 40), label: e.auth.getString("label"), relayed: Date.parse(b.relayed) || 0, unconfirmed: b.unconfirmed, sheet: code(b.sheet), last: !!b.last, heard: code(b.form), device: String(b.device || "").slice(0, 64), data: b.data || {} };
  let out;
  const review = require(`${__hooks}/lib/review.js`);
  $app.runInTransaction((tx) => {
    const same = review.seen(tx, eventId, c.id);               // also when somebody deleted it since
    out = same ? { id: same.getString("record_id"), repeated: true } : make(tx, c);
    if (!same && !out.repeated && b.kind !== "request" && !(b.kind === "log" && review.seen(tx, eventId, c.id))) review.arrived(tx, eventId, { kind: String(b.kind), client_id: c.id, via: c.sheet ? "phone" : "", sheet: c.sheet, at, record_id: out.id || "", last: c.last });
    if (c.last) review.leftOver(tx, eventId, c.sheet);
  });
  return e.json(200, out);
}

/**
 * POST /api/ecs/relay-form { clientId, eventId, stationId, readBy, sheet?, again?, rows: [{ kind: "request" | "bib" | "message", id, at, ..., original? }], removed?: [{ kind, id, original }], missing?: [line numbers of a message that did not arrive], have?: the last update that the station has }
 * One list that was read over the radio, saved as a whole or not at all. Returns { code }, the confirmation code to read back, and review: how many lines a person has to look at.
 * original: the line as a station sent it as text, when net control changed it or took it out.
 * 400 { message, row }: that row cannot be saved. { received }: this sheet was entered before; send again: true to save it all the same.
 */
function relayForm(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || ""), now = Date.now(), rows = Array.isArray(b.rows) ? b.rows : [];
  const tracking = require(`${__hooks}/lib/tracking.js`);
  tracking.access(e, eventId);
  const station = find($app, "aide_stations", String(b.stationId || ""));
  if (!station || station.getString("event_id") !== eventId) throw new BadRequestError("Choose a station of this event.");
  if (!rows.length || rows.length > 300) throw new BadRequestError("A form has 1 to 300 lines.");
  const clientId = String(b.clientId || "");
  if (!/^[a-z0-9]{15,64}$/.test(clientId)) throw new BadRequestError("The form has no valid id.");
  const label = e.auth.getString("label"), readBy = code(b.readBy), name = station.getString("name"), by = code(b.callsign);
  let out, bad = "";
  try {
    $app.runInTransaction((tx) => {
      const sent = tx.findRecordsByFilter("relay_forms", "event_id = {:e} && client_id = {:c}", "", 1, 0, { e: eventId, c: clientId })[0];
      if (sent) { out = { code: sent.getString("code"), summary: sent.getString("summary") }; return; }
      const sheet = b.sheet ? fullCode(tx, eventId, station, b.sheet) : "";
      const phone = sheet && tx.findRecordsByFilter("relay_phones", "event_id = {:e}", "", 0, 0, { e: eventId }).find((x) => x.getString("prefix") === sheet.replace(/\d+$/, "")), from = phone && find(tx, "aide_stations", phone.getString("station_id"));
      if (from && from.id !== station.id) throw new BadRequestError(`Sheet ${sheet} is from ${from.getString("name")}, not from ${name}. Choose that station, or correct the code. It can also be saved without a code.`);
      const old = sheet && !b.again && tx.findRecordsByFilter("relay_forms", "event_id = {:e} && sheet = {:s}", "-at", 1, 0, { e: eventId, s: sheet })[0];
      if (old) { out = { received: { sheet, code: old.getString("code"), at: old.getString("at"), summary: old.getString("summary") } }; return; }
      const used = tx.findRecordsByFilter("relay_forms", "event_id = {:e}", "", 0, 0, { e: eventId }).map((r) => r.getString("code"));
      let form = "";
      for (let digits = 3; !form; digits++) for (let i = 0; i < 200 && !form; i++) { const n = String(Math.floor(Math.random() * 9 * Math.pow(10, digits - 1)) + Math.pow(10, digits - 1)); if (used.indexOf(n) < 0) form = n; }
      const review = require(`${__hooks}/lib/review.js`), count = { request: 0, bib: 0, message: 0 };
      /** A line as the station sent it, for "arrivals". r.original: { at, type, bib?, comment?, item?, priority?, notes? } */
      const asSent = (r) => {
        const o = r.original, at = Date.parse(o.at), str = (v, max) => String(v || "").trim().slice(0, max), type = str(o.type, 100);
        if (isNaN(at)) throw new BadRequestError("The time that was sent is not valid.");
        return r.kind === "bib"
          ? { key: review.bibKey(type, station.id, str(o.bib, 100)), at: iso(at), data: { bib: str(o.bib, 100), type, station: station.id, station_name: name, at: iso(at), comment: str(o.comment, 2000), by: readBy } }
          : { key: type, at: iso(at), data: { type, item: str(o.item, 5000), priority: str(o.priority, 20) || "Routine", notes: str(o.notes, 5000), station_name: name, requested_by: readBy, at: iso(at) } };
      };
      let held = 0;
      rows.forEach((r) => {
        bad = String(r.id || "");
        const at = Date.parse(r.at);
        if (!/^[a-z0-9]{15}$/.test(bad) || count[r.kind] === undefined) throw new BadRequestError("Unknown line.");
        if (isNaN(at) || at > now + 5 * MIN) throw new BadRequestError("The time is not valid or is in the future.");
        const c = { id: bad, eventId, now, at, label, callsign: by, form, sheet, device: "", data: r };
        let got = null;
        if (r.kind === "request") got = request(tx, { ...c, data: { ...r, station_name: name, requested_by: readBy } });
        else if (r.kind === "message") message(tx, { ...c, data: { content: r.content, priority: r.priority, message_type: "General", from_callsign: readBy, from_station: name, to_station: "Net Control", acknowledged: true, acknowledged_by: by || "Net Control" } });
        else got = tracking.record(tx, { eventId, bib: r.bib, type: r.type, station, at, now, comment: r.comment, by: readBy || by || label, label, clientId: bad, form, sheet, anyway: !!r.anyway });
        count[r.kind]++;
        if (got && got.review) held++;
        // net control corrected this line of a message before saving it: the station's own copy will still have what it sent
        const own = r.original && r.kind !== "message" && review.seen(tx, eventId, bad);
        if (own && own.getString("via") === "radio") { const o = asSent(r); Object.keys(o).forEach((k) => own.set(k, o[k])); tx.save(own); }
      });
      // and lines that net control took out
      (Array.isArray(b.removed) ? b.removed.slice(0, 300) : []).forEach((r) => {
        if (!r.original || !sheet || r.kind === "message" || !/^[a-z0-9]{15}$/.test(String(r.id || "")) || review.seen(tx, eventId, r.id)) return;
        review.arrived(tx, eventId, { kind: r.kind, client_id: r.id, via: "radio", sheet, form, ...asSent(r), at: Date.parse(r.original.at) });
      });
      bad = "";
      held += review.leftOver(tx, eventId, sheet);
      // without the code, or with a wrong one: the sheets that lines of this form were joined with, when the phone was first
      const others = arrayOf(new DynamicModel({ sheet: "" }));
      tx.db().newQuery("SELECT DISTINCT p.sheet AS sheet FROM arrivals r JOIN arrivals p ON p.event_id = r.event_id AND p.client_id = r.joined AND p.via = 'phone' WHERE r.event_id = {:e} AND r.form = {:f} AND r.via = 'radio' AND r.joined != '' AND p.sheet != '' AND p.sheet != {:s}").bind({ e: eventId, f: form, s: sheet }).all(others);
      others.forEach((x) => { held += review.leftOver(tx, eventId, x.sheet); });
      const summary = [["request", "requests"], ["bib", "bibs"], ["message", "messages"]].filter(([k]) => count[k]).map(([k, many]) => `${count[k]} ${count[k] === 1 ? k : many}`).join(", ");
      const missing = (Array.isArray(b.missing) ? b.missing : []).map(Number).filter((n) => n > 0 && n < 1000).slice(0, 400).join(",");
      const f = new Record(tx.findCollectionByNameOrId("relay_forms"));
      const v = { event_id: eventId, code: form, sheet, client_id: clientId, station_name: name, read_by: readBy, entered_by: by || label, at: iso(now), summary, missing, have: Math.max(0, Math.floor(Number(b.have)) || 0) };
      Object.keys(v).forEach((k) => f.set(k, v[k]));
      tx.save(f);
      toldByText(tx, eventId, station, v.have, readBy, now);
      log(tx, eventId, label, { from_station: name, from_callsign: readBy, form_code: form, content: `[Relay form] ${name}${readBy ? `, read by ${readBy}` : ""}: ${summary}. Confirmation code ${form}${sheet ? `, sheet ${sheet}` : ""}.` });
      out = { code: form, summary, ...(held ? { review: held } : {}) };
    });
  } catch (err) {
    if (!bad) throw err;
    return e.json(400, { message: String((err && err.message) || err), row: bad });
  }
  return e.json(200, out);
}

/**
 * POST /api/ecs/take-back { eventId, clientId, kind }: somebody undid an entry on a device that sent it but got no answer. If it is here it goes,
 * and when it is still on its way it is not saved anymore. What net control has by radio too, or somebody joined with another one, stays.
 */
function takeBack(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || ""), kind = String(b.kind || ""), id = String(b.clientId || "");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const col = { bib: "participant_status_updates", request: "resource_requests", log: "event_logs" }[kind];
  if (!col || !/^[a-z0-9]{15,64}$/.test(id)) throw new BadRequestError("Unknown entry.");
  const review = require(`${__hooks}/lib/review.js`), changes = require(`${__hooks}/lib/changes.js`), key = kind === "bib" ? id : id.slice(0, 15);
  let out = { ok: true };
  $app.runInTransaction((tx) => {
    const line = review.seen(tx, eventId, key);
    if (!line) { review.arrived(tx, eventId, { kind, client_id: key, at: Date.now(), joined: "back", data: {} }); return; }
    const rec = find(tx, col, line.getString("record_id")), ctx = { app: tx, auth: e.auth, requestInfo: () => e.requestInfo() };
    if (!rec) return;
    if (line.getString("joined") || tx.findRecordsByFilter("arrivals", "record_id = {:r} && client_id != {:c}", "", 1, 0, { r: rec.id, c: key }).length) { out = { kept: true }; return; }
    review.join(tx, line, "back");
    if (kind === "request") {
      const was = rec.getString("status");
      rec.set("status", "Cancelled"); rec.set("notes", [rec.getString("notes"), "Taken back by the station."].filter(Boolean).join("\n"));
      tx.save(rec);
      changes.write(ctx, rec, "update", { status: was }, { status: "Cancelled" });
      return;
    }
    const p = kind === "bib" ? find(tx, "participants", rec.getString("participant_id")) : null;
    changes.write(ctx, rec, "delete", changes.plain(rec), null);
    tx.delete(rec);
    // the bib was only there because of this entry
    if (p && p.getString("runner_name") === "Unknown" && !p.getString("notes") && !tx.findRecordsByFilter("participant_status_updates", "participant_id = {:p}", "", 1, 0, { p: p.id }).length) tx.delete(tx.findRecordById("participants", p.id));
  });
  return e.json(200, out);
}

/** GET /api/ecs/station-reports?eventId= -> { stations: { id: when the server last got a bib entry from there }, catchingUp: [text], skipped: see tracking.js } */
function stationReports(e) {
  const eventId = String(e.request.url.query().get("eventId") || "");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const rows = arrayOf(new DynamicModel({ id: "", last: "" })), stations = {};
  $app.db().newQuery("SELECT aide_station_id AS id, MAX(created_date) AS last FROM participant_status_updates WHERE event_id = {:e} AND aide_station_id != '' GROUP BY aide_station_id").bind({ e: eventId }).all(rows);
  rows.forEach((r) => { stations[r.id] = String(r.last).replace(" ", "T"); });
  const catchingUp = $app.findRecordsByFilter("event_logs", "event_id = {:e} && batch_at >= {:t}", "-batch_at", 10, 0, { e: eventId, t: iso(Date.now() - BATCH_GAP_MS) }).map((r) => r.getString("content").replace("[Catching up] ", ""));
  return e.json(200, { stations, catchingUp, skipped: require(`${__hooks}/lib/tracking.js`).allSkipped($app, eventId) });
}

module.exports = { LATE_MS, catchUp, entry, log, message, reconcile, request, requestAgain, relayForm, relayPrefix, stationCode, stationOfSheet, stationReports, takeBack };
