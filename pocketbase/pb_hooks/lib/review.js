// Copies of the same entry that arrive by different ways, and the few that a person has to look at.
//
// What a station reads over the radio is typed in by net control, and later the phone sends its own copy. The record may have been
// corrected or deleted by then. So every line is also kept as it arrived ("arrivals"), and a copy is compared with that. Net control's
// version always stays until somebody decides otherwise on the Review page.

const MIN = 60 * 1000;
const EDITED_MS = MIN;               // a form is saved with whole minutes, so less than this is not a correction
const ANSWERS = ["mine", "theirs", "both"];

const iso = (ms) => new Date(ms).toISOString();
const ms = (v) => Date.parse(String(v || "").replace(" ", "T")) || 0;
const json = (r, f) => { try { return JSON.parse(r.getString(f)) || {}; } catch (_) { return {}; } };
const find = (app, col, id) => { try { return id ? app.findRecordById(col, id) : null; } catch (_) { return null; } };
const COLLECTION = { bib: "participant_status_updates", request: "resource_requests" };

/** The arrival with this id, if it was sent before. */
const seen = (tx, eventId, clientId) => (clientId ? tx.findRecordsByFilter("arrivals", "event_id = {:e} && client_id = {:c}", "", 1, 0, { e: eventId, c: clientId })[0] || null : null);

const bibKey = (type, station, bib) => `${type}|${station}|${String(bib).trim().toUpperCase()}`;

/** Keep a line as it arrived. v: { kind, client_id, via, sheet, form, key, at (ms), data, record_id, joined, last } */
function arrived(tx, eventId, v) {
  if (!v.client_id) return null;
  const r = new Record(tx.findCollectionByNameOrId("arrivals"));
  r.set("event_id", eventId);
  Object.keys(v).forEach((k) => r.set(k, k === "at" ? iso(v.at) : v[k]));
  tx.save(r);
  return r;
}

/** Lines that came the other way and have no second copy yet, nearest in time first. */
function lines(tx, eventId, filter, values, at) {
  return tx.findRecordsByFilter("arrivals", `event_id = {:e} && joined = '' && ${filter}`, "", 0, 0, { e: eventId, ...values })
    .sort((a, b) => Math.abs(ms(a.getString("at")) - at) - Math.abs(ms(b.getString("at")) - at));
}

function join(tx, line, clientId) { if (line) { line.set("joined", clientId || "copy"); tx.save(line); } }

/** The arrival that became this record and has no second copy yet; { gone: true } when it has one. */
function lineOf(tx, recordId, via) {
  const all = tx.findRecordsByFilter("arrivals", "record_id = {:r} && via = {:v}", "", 0, 0, { r: recordId, v: via });
  return { line: all.find((a) => !a.getString("joined")) || null, gone: all.length > 0 && all.every((a) => a.getString("joined")) };
}

/** A bib entry as it is now, in the shape of arrivals.data. */
function bibNow(tx, u) {
  const p = find(tx, "participants", u.getString("participant_id"));
  return { bib: p ? p.getString("bib_number") : u.getString("bib_number"), type: u.getString("update_type"), station: u.getString("aide_station_id"), station_name: u.getString("aide_station_name"), at: iso(ms(u.getString("timestamp"))), comment: u.getString("comment"), by: u.getString("recorded_by") };
}
const requestNow = (r) => ({ type: r.getString("type"), item: r.getString("item"), priority: r.getString("priority"), notes: r.getString("notes"), status: r.getString("status"), station_name: r.getString("station_name"), requested_by: r.getString("requested_by"), at: iso(ms(r.getString("made_at")) || ms(r.getString("created_date"))) });

const timeEdited = (now, was) => Math.abs(ms(now.at) - ms(was.at)) >= EDITED_MS;
/** Whether a person changed this bib entry since it arrived. */
const bibEdited = (now, was) => bibKey(now.type, now.station, now.bib) !== bibKey(was.type, was.station, was.bib) || timeEdited(now, was);

/** Two copies that do not agree. line: the first one; mine: what net control made of it, or null when it is deleted. */
function hold(tx, eventId, { kind, reason, line, recordId, mine, theirs, sheet, form, arrivalId }) {
  const values = { event_id: eventId, kind, reason, arrival_id: arrivalId || "", record_id: recordId || "", station_name: theirs.station_name || (mine || {}).station_name || "", sheet: sheet || "", form: form || "", at: iso(Date.now()) };
  let left = mine;
  if (!left) {
    // who deleted it, so that somebody can be asked
    const by = tx.findRecordsByFilter("changes", "event_id = {:e} && record_id = {:r} && action = 'delete'", "-at", 1, 0, { e: eventId, r: line.getString("record_id") })[0];
    left = { ...json(line, "data"), deleted: true, deleted_by: by ? by.getString("by") || by.getString("login") : "", deleted_at: by ? by.getString("at") : "" };
  }
  const r = new Record(tx.findCollectionByNameOrId("reviews"));
  Object.keys(values).forEach((k) => r.set(k, values[k]));
  r.set("mine", left); r.set("theirs", theirs);
  tx.save(r);
  return r;
}

/**
 * The phone has sent everything that was on this sheet. A bib on the form that is not on the phone was probably heard wrong: 43 for
 * 42. The 42 is saved, and somebody has to look at the 43.
 *
 * Also the lines of forms that came without the code, or with a wrong one, when other lines of them were joined with this sheet. Those are
 * only asked about when the phone has something that looks like it and was not on the form: a paper list can have entries of two phones.
 */
function leftOver(tx, eventId, sheet) {
  if (!sheet || !tx.findRecordsByFilter("arrivals", "event_id = {:e} && sheet = {:s} && via = 'phone' && last = true", "", 1, 0, { e: eventId, s: sheet }).length) return 0;
  const rest = (via) => tx.findRecordsByFilter("arrivals", "event_id = {:e} && sheet = {:s} && via = {:v} && kind = 'bib' && joined = ''", "at", 0, 0, { e: eventId, s: sheet, v: via });
  const phone = rest("phone"), forms = arrayOf(new DynamicModel({ form: "" }));
  if (phone.length) tx.db().newQuery("SELECT DISTINCT r.form AS form FROM arrivals p JOIN arrivals r ON r.event_id = p.event_id AND r.client_id = p.joined AND r.via = 'radio' WHERE p.event_id = {:e} AND p.sheet = {:s} AND p.via = 'phone' AND p.joined != '' AND r.sheet != {:s} AND r.form != ''").bind({ e: eventId, s: sheet }).all(forms);
  const strays = [];
  forms.forEach((f) => { lines(tx, eventId, "kind = 'bib' && via = 'radio' && form = {:f} && sheet != {:s}", { f: f.form, s: sheet }, 0).forEach((l) => strays.push(l)); });
  let n = 0;
  rest("radio").map((line) => [line, false]).concat(strays.map((line) => [line, true])).forEach(([line, stray]) => {
    const was = json(line, "data"), u = find(tx, "participant_status_updates", line.getString("record_id"));
    if (!u || was.anyway || bibEdited(bibNow(tx, u), was)) return;               // net control has looked at it already
    // what it was, most likely: the same bib with another time or entry, or another bib at that moment
    const apart = (x) => Math.abs(ms(x.d.at) - ms(was.at)), bib = (x) => String(x.d.bib).trim().toUpperCase() === String(was.bib).trim().toUpperCase();
    const rank = (x) => (bib(x) && x.d.type === was.type && apart(x) <= 120 * MIN ? 0 : bib(x) && apart(x) <= 3 * MIN ? 1 : x.d.type === was.type && apart(x) <= 3 * MIN ? 2 : 9);
    const near = phone.map((p) => ({ p, d: json(p, "data") })).filter((x) => x.d.station === was.station && rank(x) < 9).sort((a, b) => rank(a) - rank(b) || apart(a) - apart(b))[0];
    if (stray && !near) return;
    if (near) phone.splice(phone.indexOf(near.p), 1);
    hold(tx, eventId, { kind: "bib", reason: "unheard", line, recordId: u.id, mine: bibNow(tx, u), theirs: near ? { ...near.d, record: near.p.getString("record_id") } : { station_name: was.station_name }, sheet, form: line.getString("form"), arrivalId: line.id });
    join(tx, line, "review");
    n++;
  });
  return n;
}

/**
 * POST /api/ecs/review { id, decision: "mine" | "theirs" | "both" }: keep net control's record, the one of the station's device, or both.
 * "unheard" is about two records that are both saved, when the device has one at about the same time (theirs.bib): then the other one is deleted.
 */
function decide(e) {
  const b = e.requestInfo().body || {}, first = find($app, "reviews", String(b.id || "")), decision = String(b.decision || "");
  if (!first) throw new NotFoundError("This is gone.");
  const eventId = first.getString("event_id"), label = e.auth ? e.auth.getString("label") : "";
  const tracking = require(`${__hooks}/lib/tracking.js`), entries = require(`${__hooks}/lib/entries.js`), changes = require(`${__hooks}/lib/changes.js`);
  tracking.access(e, eventId);
  const reason = first.getString("reason"), kind = first.getString("kind");
  if (ANSWERS.indexOf(decision) < 0 || (decision === "both" && (reason === "deleted" || (reason === "unheard" && !json(first, "theirs").bib)))) throw new BadRequestError("Unknown answer.");
  const by = changes.callsign(e) || label;
  let already = "";
  $app.runInTransaction((tx) => {
    const r = tx.findRecordById("reviews", first.id);
    if (r.getString("decision")) { already = r.getString("decided_by"); return; }
    const ctx = { app: tx, auth: e.auth, requestInfo: () => e.requestInfo() };
    const theirs = json(r, "theirs"), rec = find(tx, COLLECTION[kind], r.getString("record_id")), arrival = find(tx, "arrivals", r.getString("arrival_id"));
    r.set("mine", rec ? (kind === "bib" ? bibNow(tx, rec) : requestNow(rec)) : json(r, "mine"));     // as it was when somebody decided
    const add = () => {
      const id = kind === "bib"
        ? tracking.record(tx, { eventId, bib: theirs.bib, type: theirs.type, station: find(tx, "aide_stations", theirs.station), at: ms(theirs.at), now: Date.now(), comment: theirs.comment, by: theirs.by || by, label, clientId: arrival ? arrival.getString("client_id") : "", form: r.getString("form"), decided: true }, e).id
        : entries.requestAgain(tx, { eventId, at: ms(theirs.at), label, sheet: r.getString("sheet"), form: r.getString("form"), data: theirs }).id;
      if (arrival) { arrival.set("record_id", id); tx.save(arrival); }
    };
    if (reason === "unheard") {
      const gone = decision === "theirs" ? rec : decision === "mine" && theirs.record ? find(tx, COLLECTION.bib, theirs.record) : null;
      if (gone) {
        const p = find(tx, "participants", gone.getString("participant_id"));
        changes.write(ctx, gone, "delete", changes.plain(gone), null);
        tx.delete(gone);
        // the bib was only there because it was heard wrong
        if (p && p.getString("runner_name") === "Unknown" && !p.getString("notes") && !tx.findRecordsByFilter("participant_status_updates", "participant_id = {:p}", "", 1, 0, { p: p.id }).length) tx.delete(tx.findRecordById("participants", p.id));
      }
    } else if (decision === "both" || (decision === "theirs" && !rec)) add();
    else if (decision === "theirs") {
      const p = tracking.bibOf(tx, eventId, theirs.bib, label), before = {}, after = {};
      const v = { participant_id: p.id, bib_number: p.getString("bib_number"), update_type: theirs.type, aide_station_id: theirs.station, aide_station_name: theirs.station_name, timestamp: iso(ms(theirs.at)) };
      Object.keys(v).forEach((k) => { if (rec.getString(k) !== v[k]) { before[k] = rec.getString(k); after[k] = v[k]; rec.set(k, v[k]); } });
      rec.set("stop_fixed", false);
      tx.save(rec);
      changes.write(ctx, rec, "update", before, after);
    }
    r.set("decision", decision); r.set("decided_by", by); r.set("decided_at", iso(Date.now()));
    tx.save(r);
    const mine = json(r, "mine"), about = kind === "bib" ? `Bib ${theirs.bib || mine.bib}` : `Request "${theirs.item}"`;
    const what = {
      deleted: { mine: "stays deleted", theirs: "device record restored" },
      unheard: theirs.bib ? { mine: "NCO record kept, device record deleted", theirs: "device record kept, NCO record deleted", both: "both records kept" } : { mine: "NCO record kept, although the device does not have it", theirs: "NCO record deleted, it was heard wrong" },
      changed: { mine: "NCO record kept", theirs: "device record used", both: "both records kept" },
      station: { mine: "NCO record kept", theirs: "device record used", both: "both records kept" },
      time: { mine: "NCO record kept", theirs: "device record used", both: "both records kept" },
    }[reason][decision];
    entries.log(tx, eventId, label, { from_station: r.getString("station_name"), from_callsign: by, content: `[Review] ${reason === "unheard" ? `Bib ${mine.bib}` : about}: ${what}.` });
  });
  return e.json(200, already ? { already } : { ok: true });
}

/** GET /api/ecs/reviews?eventId= -> { open: [...], odd: [...], doubles: [...], done: [...] }; with count=1 only { count }. */
function list(e) {
  const q = e.request.url.query(), eventId = String(q.get("eventId") || "");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const total = (sql) => { const m = new DynamicModel({ n: 0 }); $app.db().newQuery(`SELECT COUNT(*) AS n FROM ${sql}`).bind({ e: eventId }).one(m); return m.n; };
  // also those who were seen further on, but not at the stations in between
  const far = require(`${__hooks}/lib/tracking.js`).allSkipped($app, eventId), odds = () => total("participants WHERE event_id = {:e} AND odd_id != ''") + far.filter((x) => !$app.findRecordById("participants", x.id).getString("odd_id")).length;
  if (q.get("count")) return e.json(200, { count: total("reviews WHERE event_id = {:e} AND decision = ''") + odds() + total("resource_requests WHERE event_id = {:e} AND duplicate_of != ''") });
  const E = { e: eventId };
  const show = (r) => {
    const rec = r.getString("decision") ? null : find($app, COLLECTION[r.getString("kind")], r.getString("record_id")), out = {};
    ["id", "kind", "reason", "station_name", "sheet", "form", "at", "decision", "decided_by", "decided_at"].forEach((k) => { out[k] = r.getString(k); });
    return { ...out, mine: rec ? (out.kind === "bib" ? bibNow($app, rec) : requestNow(rec)) : json(r, "mine"), theirs: json(r, "theirs") };
  };
  const ids = {};
  far.forEach((x) => { ids[x.id] = x; });
  const odd = far.map((x) => $app.findRecordById("participants", x.id)).concat($app.findRecordsByFilter("participants", "event_id = {:e} && odd_id != ''", "bib_number", 200, 0, E).filter((p) => !ids[p.id])).map((p) => {
    const x = ids[p.id], u = find($app, "participant_status_updates", x ? x.odd_id : p.getString("odd_id"));
    return u ? { id: u.id, participant_id: p.id, name: p.getString("runner_name"), flag: x ? x.odd_flag : p.getString("odd_flag"), ...(x ? { missed: x.missed } : {}), ...bibNow($app, u) } : null;
  }).filter(Boolean);
  const doubles = $app.findRecordsByFilter("resource_requests", "event_id = {:e} && duplicate_of != ''", "created_date", 200, 0, E).map((r) => {
    const other = find($app, "resource_requests", r.getString("duplicate_of"));
    return { id: r.id, mine: other ? requestNow(other) : null, theirs: requestNow(r) };
  });
  return e.json(200, { open: $app.findRecordsByFilter("reviews", "event_id = {:e} && decision = ''", "at", 500, 0, E).map(show), odd, doubles, done: $app.findRecordsByFilter("reviews", "event_id = {:e} && decision != ''", "-decided_at", 50, 0, E).map(show) });
}

module.exports = { arrived, bibEdited, bibKey, bibNow, decide, hold, join, json, leftOver, lineOf, lines, list, ms, seen, timeEdited };
