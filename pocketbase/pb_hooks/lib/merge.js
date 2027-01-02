// Net control worked on the backup server while the main server was gone (lib/backup.js). This puts that work into the event on the main
// server, where stations may have sent their own entries meanwhile. Runs on the main server, in one transaction.
//
// The work is what differs from the copy that net control started from: records added, changed (both versions) and deleted. Against the event
// as it is now: changed on one side only, that side counts. Changed on both, a person decides.
//
// What a station read over the radio and its device sent itself is one entry. Which of the two gets here first must not matter. So the lines
// from devices that net control also has by radio are taken out, the work goes in, and those lines arrive again: then it is as if net control
// was first, and the same rules join them as on any other day (lib/tracking.js, lib/entries.js, lib/review.js).

const MIN = 60 * 1000, EARLY_MS = 10 * MIN, HEARD_MS = 30 * MIN, ALIKE_MS = 120 * MIN;          // as in tracking.js and entries.js
// worked out from other records: done again at the end
const DERIVED = {
  participants: ["current_location_station_id", "current_location_name", "last_update_date", "current_stop_id", "last_sighting_type", "bib_key", "pace_mph", "clock_mile", "clock_start", "in_since", "check_status", "check_until", "check_at", "check_by", "check_comment", "odd_id", "odd_flag", "missed_gates", "pace_from", "pace_to", "leap"],
  participant_status_updates: ["flag"],
};
const NOT = ["station_links"];                                       // which devices are connected to which server
// both are right, and nobody should be asked: net control's
const OURS = { participants: ["status"], event_logs: ["acknowledged_by", "batch", "batch_at"], resource_requests: ["acknowledged_by"], nco_tasks: ["done_slot", "done_at", "done_by"], operators: ["last_heard"], reviews: ["mine", "theirs", "decision", "decided_by", "decided_at"], bulletin_acks: ["how", "by", "at"] };
const THEIRS = { arrivals: ["joined", "record_id", "last"] };
const INSIDE = ["arrivals", "bulletin_acks", "changes", "relay_phones", "reviews"];          // not counted: nobody entered these
const SECRET = ["pin"];                                              // a PIN is changed on the main server only
const COURSE = ["races", "race_stops"];
const NAME = ["name", "callsign", "bib_number", "label", "operator_callsign", "item", "message_number", "subject", "content", "station_name"];

const iso = (ms) => new Date(ms).toISOString();
const ms = (v) => Date.parse(String(v || "").replace(" ", "T")) || 0;
const same = (a, b) => (a === null || a === undefined ? "" : a) === (b === null || b === undefined ? "" : b);
const find = (app, col, id) => { try { return id ? app.findRecordById(col, id) : null; } catch (_) { return null; } };

/**
 * w: { columns: { c: [names] }, rows: { c: { added: [row], changed: [[before, now]], deleted: [row] } }, lists, people: ids of the bibs in the
 * copy that net control started from, ids: { old: new } from work that was brought back before }
 * answers: { "collection:id": "mine" (net control's) | "main" }
 * Returns { added, changed, deleted, joined, review, asks: [{ key, collection, name, what, fields: [{ name, mine, main }] }], ids }. With asks left, the caller undoes it all.
 */
function merge(tx, eventId, w, answers) {
  const out = { added: 0, changed: 0, deleted: 0, joined: 0, review: 0, asks: [], ids: { ...(w.ids || {}) } };
  const names = Object.keys(w.rows).filter((c) => NOT.indexOf(c) < 0), col = (c) => w.columns[c], at = (c, k) => col(c).indexOf(k);
  const key = (c) => (c === "events" ? "id" : "event_id"), run = (sql, bind) => tx.db().newQuery(sql).bind(bind).execute();
  const all = (sql, bind) => { const l = arrayOf(new DynamicModel({ j: "" })); tx.db().newQuery(sql).bind(bind).all(l); return l.map((x) => JSON.parse(x.j)); };
  const list = (c) => col(c).map((k) => `\`${k}\``).join(", ");
  const now = (c, id) => all(`SELECT json_array(${list(c)}) AS j FROM \`${c}\` WHERE id = {:i} AND ${key(c)} = {:e}`, { i: id, e: eventId })[0] || null;
  const set = (c, id, k, v) => run(`UPDATE \`${c}\` SET \`${k}\` = json_extract({:v}, '$[0]') WHERE id = {:i} AND ${key(c)} = {:e}`, { v: JSON.stringify([v]), i: id, e: eventId });
  const fresh = [];          // what arrives new: somebody may have to be told (lib/alerts.js)
  const insert = (c, row) => {
    if (c === "event_logs" || c === "resource_requests") fresh.push([c, row[at(c, "id")]]);
    run(`INSERT INTO \`${c}\` (${list(c)}) SELECT ${col(c).map((_, i) => `json_extract({:r}, '$[${i}]')`).join(", ")}`, { r: JSON.stringify(row) });
  };
  const remove = (c, id) => run(`DELETE FROM \`${c}\` WHERE id = {:i} AND ${key(c)} = {:e}`, { i: id, e: eventId });
  const val = (c, row, k) => row[at(c, k)];
  const has = (c, filter, bind) => tx.findRecordsByFilter(c, `event_id = {:e} && ${filter}`, "", 1, 0, { e: eventId, ...bind })[0] || null;
  const tracking = require(`${__hooks}/lib/tracking.js`), entries = require(`${__hooks}/lib/entries.js`), review = require(`${__hooks}/lib/review.js`);
  const touched = {}, people = {};
  (w.people || []).forEach((id) => { people[out.ids[id] || id] = true; });
  let course = false;
  const tally = (what, c) => { if (INSIDE.indexOf(c) < 0) out[what]++; };

  // ids that became other ones when earlier work was brought back
  const ids = Object.keys(out.ids);
  if (ids.length) {
    const swap = (v) => { if (typeof v !== "string" || v.length < 15) return v; if (out.ids[v]) return out.ids[v]; return /^[\[{]/.test(v) ? v.replace(/"([a-z0-9]{15})"/g, (m, id) => (out.ids[id] ? `"${out.ids[id]}"` : m)) : v; };
    names.forEach((c) => { const r = w.rows[c]; r.added = r.added.map((x) => x.map(swap)); r.changed = r.changed.map((p) => p.map((x) => x.map(swap))); r.deleted = r.deleted.map((x) => x.map(swap)); });
  }
  names.forEach((c) => { const r = w.rows[c]; [].concat(r.added, r.deleted, ...r.changed).forEach((x) => { if (x.length !== col(c).length || !/^[a-zA-Z0-9]{1,40}$/.test(val(c, x, "id")) || val(c, x, key(c)) !== eventId) throw new BadRequestError("This is not work on this event."); }); });

  // ---- 1. lines from devices that net control also has by radio: out, for now
  const heard = (w.rows.arrivals || { added: [] }).added.map((r) => { const o = {}; col("arrivals").forEach((k, i) => { o[k] = r[i]; }); return o; }).filter((a) => (!a.joined || (a.joined === "review" && a.via === "radio")) && (a.via === "radio" || (a.kind === "bib" && !a.via && (JSON.parse(a.data || "{}") || {}).hand)));
  const logs = {}, sheets = {}, bibs = {}, wants = heard.filter((a) => a.kind === "request").map((a) => ({ type: a.key, at: ms(a.at), station: (JSON.parse(a.data || "{}") || {}).station_name }));
  heard.forEach((a) => { if (a.sheet) sheets[a.sheet] = true; if (a.kind === "bib") (bibs[a.key] = bibs[a.key] || []).push(ms(a.at)); });
  // the same bib in the same minute at another station: see tracking.js
  const who = (key) => { const k = String(key).split("|"); return `${k[0]}|${k.slice(2).join("|")}`; }, minutes = {};
  heard.forEach((a) => { if (a.kind === "bib" && a.via) (minutes[who(a.key)] = minutes[who(a.key)] || []).push(ms(a.at)); });
  const said = heard.filter((a) => a.kind === "log").map((a) => ms(a.at));
  const again = !heard.length ? [] : tx.findRecordsByFilter("arrivals", "event_id = {:e} && joined = '' && (via = 'phone' || via = '') && (kind = 'bib' || kind = 'request' || kind = 'log')", "@rowid", 0, 0, { e: eventId })
    .filter((a) => (a.getString("sheet") && sheets[a.getString("sheet")]) || (a.getString("kind") === "bib" && (bibs[a.getString("key")] || []).some((t) => Math.abs(t - ms(a.getString("at"))) <= (a.getString("via") ? HEARD_MS : EARLY_MS)))
      || (a.getString("kind") === "bib" && a.getString("via") === "phone" && (minutes[who(a.getString("key"))] || []).some((t) => Math.abs(t - ms(a.getString("at"))) <= MIN))
      || (a.getString("kind") === "log" && said.some((t) => Math.abs(t - ms(a.getString("at"))) <= MIN))
      // one that only looks like a request of net control is marked when it comes second
      || (a.getString("kind") === "request" && wants.some((x) => x.type === a.getString("key") && Math.abs(x.at - ms(a.getString("at"))) <= ALIKE_MS && x.station === review.json(a, "data").station_name)))
    .map((a) => takeOut(a)).filter(Boolean);
  function takeOut(a) {
    const kind = a.getString("kind"), c = { bib: "participant_status_updates", request: "resource_requests", log: "event_logs" }[kind], rec = find(tx, c, a.getString("record_id"));
    if (!rec) return null;                                           // somebody deleted it here: then it stays deleted
    const line = { kind, id: a.getString("client_id"), sheet: a.getString("sheet"), at: ms(a.getString("at")), last: a.getBool("last"), data: review.json(a, "data"), created: rec.getString("created_date"), label: rec.getString("created_by"), rec: {}, old: rec.id };
    rec.collection().fields.fieldNames().forEach((k) => { line.rec[k] = rec.getString(k); });
    if (kind === "bib") {
      const is = review.bibNow(tx, rec);
      if (review.bibEdited(is, line.data)) { line.data = { ...line.data, ...is }; line.at = ms(is.at); }          // corrected here: that is what the station means now
      const p = rec.getString("participant_id");
      remove(c, rec.id); touched[p] = true;
      const who = find(tx, "participants", p);
      // only here because of this line
      if (who && !people[p] && who.getString("runner_name") === "Unknown" && !who.getString("notes") && !has("participant_status_updates", "participant_id = {:p}", { p })) remove("participants", p);
    } else {
      if (kind === "request") { const start = `[Resource Request] NEW: ${rec.getString("type")} \u2014 ${rec.getString("item")}`, t = ms(line.created); line.log = tx.findRecordsByFilter("event_logs", "event_id = {:e} && message_type = 'Resource Request' && type = 'system_event' && content ~ '[Resource Request] NEW'", "", 0, 0, { e: eventId }).filter((l) => l.getString("content").indexOf(start) === 0 && !logs[l.id] && Math.abs(ms(l.getString("created_date")) - t) < 5000)
        .sort((x, y) => Math.abs(ms(x.getString("created_date")) - t) - Math.abs(ms(y.getString("created_date")) - t)).map((l) => l.id)[0] || ""; logs[line.log] = true; }
      remove(c, rec.id);
    }
    remove("arrivals", a.id);
    return line;
  }

  // The same for what net control had by radio before, and changed or deleted since: the device's copy was joined with it here. Apart again.
  const JOINED = { participant_status_updates: ["timestamp", "via", "client_id", "comment"], resource_requests: ["notes", "requested_by", "station_name", "quantity", "unit", "made_at", "relay_code", "form_code", "phone_id"], event_logs: ["created_date", "content", "from_callsign", "from_station", "form_code"] };
  Object.keys(JOINED).forEach((c) => {
    const w1 = w.rows[c];
    [...w1.deleted, ...(c === "participant_status_updates" ? w1.changed.map(([was]) => was) : [])].forEach((was) => {
      const id = val(c, was, "id"), phone = has("arrivals", "record_id = {:r} && via = 'phone' && joined != ''", { r: id }), radio = phone && has("arrivals", "record_id = {:r} && via = 'radio' && joined = {:c}", { r: id, c: phone.getString("client_id") });
      if (!radio || !find(tx, c, id)) return;
      again.push({ kind: phone.getString("kind"), id: phone.getString("client_id"), sheet: phone.getString("sheet"), at: ms(phone.getString("at")), last: phone.getBool("last"), data: review.json(phone, "data"), created: "", label: "", rec: c === "event_logs" ? { from_callsign: "", from_station: "" } : { status: "Pending" }, old: "" });
      JOINED[c].forEach((k) => set(c, id, k, val(c, was, k)));
      set("arrivals", radio.id, "joined", ""); remove("arrivals", phone.id);
    });
  });

  // ---- 2. net control's work
  const ask = (c, id, what, fields, row) => {
    const k = `${c}:${id}`, a = (answers || {})[k];
    if (a === "mine" || a === "main") return a;
    out.asks.push({ key: k, collection: c, name: String(NAME.map((n) => (at(c, n) >= 0 ? val(c, row, n) : "")).filter(Boolean)[0] || "").slice(0, 200), what, fields });
    return "main";
  };
  const skip = (c, k) => k === "updated_date" || (DERIVED[c] || []).indexOf(k) >= 0 || (c === "events" && SECRET.indexOf(k) >= 0);
  const fix = (c, row, k, v) => (k === "bib_key" && c === "participants" ? "" : v);
  const own = (c, row) => row.map((v, i) => fix(c, row, col(c)[i], v));
  const note = (c, row) => { if (c === "participants") touched[val(c, row, "id")] = true; if (c === "participant_status_updates") touched[val(c, row, "participant_id")] = true; if (COURSE.indexOf(c) >= 0) course = true; };
  const settle = [];

  names.forEach((c) => {
    const r = w.rows[c];
    r.deleted.forEach((was) => {
      const id = val(c, was, "id"), is = now(c, id);
      note(c, was);
      if (!is || c === "events") return;
      const diff = col(c).filter((k, i) => !skip(c, k) && (OURS[c] || []).indexOf(k) < 0 && !same(was[i], is[i]));
      // here somebody entered something for it meanwhile
      const gone = (x) => w.rows.participant_status_updates.deleted.some((d) => val("participant_status_updates", d, "id") === x.id);
      const used = c === "participants" ? tx.findRecordsByFilter("participant_status_updates", "event_id = {:e} && participant_id = {:p}", "", 0, 0, { e: eventId, p: id }).some((x) => !gone(x)) : c === "aide_stations" ? tx.findRecordsByFilter("participant_status_updates", "event_id = {:e} && aide_station_id = {:p}", "", 0, 0, { e: eventId, p: id }).some((x) => !gone(x) && !w.rows.participant_status_updates.changed.some(([, n]) => val("participant_status_updates", n, "id") === x.id)) : false;
      if ((used || diff.length) && c !== "arrivals" && ask(c, id, used ? "used" : "deleted here", diff.map((k) => ({ name: k, mine: "", main: val(c, is, k) })), is) === "main") return;
      remove(c, id); tally("deleted", c);
    });
    r.changed.forEach(([was, mine]) => {
      const id = val(c, mine, "id"), is = now(c, id);
      const fields = col(c).filter((k, i) => !skip(c, k) && !same(was[i], mine[i]));
      note(c, was); note(c, mine);
      if (c === "participant_status_updates" && val(c, mine, "stop_fixed") === val(c, was, "stop_fixed")) { const i = fields.indexOf("stop_id"); if (i >= 0) fields.splice(i, 1); }
      if (!fields.length) return;
      if (!is) { if (c !== "events" && ask(c, id, "deleted there", fields.map((k) => ({ name: k, mine: val(c, mine, k), main: "" })), mine) === "mine") { insert(c, own(c, mine)); if (c === "participants") settle.push(id); tally("changed", c); } return; }
      const both = [], put = [];
      fields.forEach((k) => {
        const a = val(c, was, k), m = val(c, mine, k), b = val(c, is, k);
        if (same(m, b)) return;
        if (same(a, b) || (OURS[c] || []).indexOf(k) >= 0) put.push(k);
        else if ((THEIRS[c] || []).indexOf(k) >= 0) return;
        else if (["latitude", "longitude"].indexOf(k) >= 0 && /aprs/i.test(String(val(c, is, "position_source")))) return;
        else both.push(k);
      });
      if (both.length && ask(c, id, "changed", both.map((k) => ({ name: k, mine: val(c, mine, k), main: val(c, is, k) })), is) === "mine") put.push(...both);
      put.forEach((k) => { if (k !== "bib_key") set(c, id, k, val(c, mine, k)); });
      if (c === "participants" && put.indexOf("bib_number") >= 0) { set(c, id, "bib_key", ""); settle.push(id); }
      if (put.length) tally("changed", c);
    });
    // thousands of them after a long outage: looked up and saved together
    const words = (k) => { const l = arrayOf(new DynamicModel({ v: "" })), o = {}; if (r.added.length) { tx.db().newQuery(`SELECT \`${k}\` AS v FROM \`${c}\` WHERE ${key(c)} = {:e}`).bind({ e: eventId }).all(l); l.forEach((x) => { if (x.v) o[x.v] = true; }); } return o; };
    const there = words("id"), sent = c === "arrivals" || c === "participant_status_updates" ? words("client_id") : {}, rows = [];
    r.added.forEach((mine) => {
      const id = val(c, mine, "id"), is = there[id] ? now(c, id) : null;
      note(c, mine);
      if (is) {
        // it came before: from the other backup server, or the answer was lost then
        if (c === "bulletin_acks") { if (ms(val(c, mine, "at")) < ms(val(c, is, "at"))) ["how", "by", "at"].forEach((k) => set(c, id, k, val(c, mine, k))); return; }          // the earliest, as in entries.js
        const both = col(c).filter((k, i) => !skip(c, k) && (OURS[c] || []).indexOf(k) < 0 && (THEIRS[c] || []).indexOf(k) < 0 && k !== "stop_id" && !same(mine[i], is[i]));
        if (both.length && ask(c, id, "changed", both.map((k) => ({ name: k, mine: val(c, mine, k), main: val(c, is, k) })), is) === "mine") { both.forEach((k) => set(c, id, k, val(c, mine, k))); tally("changed", c); }
        return;
      }
      const taken = {
        arrivals: () => sent[val(c, mine, "client_id")],
        participant_status_updates: () => sent[val(c, mine, "client_id")],
        relay_phones: () => has(c, "(prefix = {:v} || (station_id = {:s} && device = {:d}))", { v: val(c, mine, "prefix"), s: val(c, mine, "station_id"), d: val(c, mine, "device") }),
      }[c];
      if (taken && taken()) return;
      const row = own(c, mine);
      if (c === "relay_forms") while (has(c, "code = {:v}", { v: row[at(c, "code")] })) row[at(c, "code")] += "P";
      // net control's numbers are the ones that stations got
      if (c === "station_updates") { const o = has(c, "station_id = {:s} && number = {:n}", { s: val(c, mine, "station_id"), n: val(c, mine, "number") }); if (o) remove(c, o.id); }
      if (["relay_phones", "relay_forms", "station_updates"].indexOf(c) >= 0) insert(c, row); else rows.push(row);          // those are compared with each other
      tally("added", c);
      if (c === "participants") settle.push(id);
    });
    if (rows.length) run(`INSERT INTO \`${c}\` (${list(c)}) SELECT ${col(c).map((_, i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each({:r})`, { r: JSON.stringify(rows) });
  });

  // ---- 3. one record per bib
  settle.forEach((id) => {
    const p = find(tx, "participants", id);
    if (!p) return;
    const k = `${eventId}:${p.getString("bib_number").trim().toUpperCase()}`, other = tx.findRecordsByFilter("participants", "bib_key = {:k} && id != {:i}", "", 1, 0, { k, i: id })[0];
    if (!other) { set("participants", id, "bib_key", k); return; }
    // the same bib on both sides. The one that was in the event longest stays
    const stays = people[id] && !people[other.id] ? p : other, goes = stays === p ? other : p, name = goes.getString("runner_name");
    run("UPDATE participant_status_updates SET participant_id = {:s} WHERE participant_id = {:g} AND event_id = {:e}", { s: stays.id, g: goes.id, e: eventId });
    const notes = [stays.getString("notes")];
    if (name && name !== "Unknown" && name !== stays.getString("runner_name")) { if (["", "Unknown"].indexOf(stays.getString("runner_name")) >= 0) set("participants", stays.id, "runner_name", name); else notes.push(`Also entered as: ${name}`); }
    if (goes.getString("notes") && notes[0].indexOf(goes.getString("notes")) < 0) notes.push(goes.getString("notes"));
    if (notes.length > 1) set("participants", stays.id, "notes", notes.filter(Boolean).join("\n"));
    if (!stays.getString("race_id") && goes.getString("race_id")) set("participants", stays.id, "race_id", goes.getString("race_id"));
    if (goes.getString("status") !== "Active" && stays.getString("status") === "Active") set("participants", stays.id, "status", goes.getString("status"));
    remove("participants", goes.id);
    set("participants", stays.id, "bib_key", k);
    if (goes === p) out.ids[p.id] = other.id;
    touched[stays.id] = true; out.joined++;
  });
  // entries for something that was deleted on the other side: that comes back, nothing is without its bib
  (w.rows.participant_status_updates || { added: [] }).added.forEach((r) => {
    const u = find(tx, "participant_status_updates", val("participant_status_updates", r, "id"));
    if (!u || find(tx, "participants", u.getString("participant_id"))) return;
    const bib = u.getString("bib_number"), k = `${eventId}:${bib.trim().toUpperCase()}`, p = tx.findRecordsByFilter("participants", "bib_key = {:k}", "", 1, 0, { k })[0] || tracking.bibOf(tx, eventId, bib, u.getString("created_by"));
    set("participant_status_updates", u.id, "participant_id", p.id); touched[p.id] = true;
  });

  // ---- 4. the lines of step 1 arrive again
  const e = { auth: null, requestInfo: () => ({ headers: {} }) }, sheetsDone = {};
  again.forEach((l) => {
    const last = tx.findRecordsByFilter("event_logs", "event_id = {:e}", "-@rowid", 1, 0, { e: eventId })[0];
    const c = { id: l.id, eventId, now: Date.now(), at: l.at, callsign: "", label: l.label, sheet: l.sheet, last: l.last, heard: "", relayed: 0, unconfirmed: false, device: l.rec.device || "", quiet: true };
    let got;
    if (l.kind === "bib") got = tracking.record(tx, { eventId, bib: l.data.bib, type: l.data.type, station: find(tx, "aide_stations", l.data.station), at: l.at, now: c.now, comment: l.data.comment, by: l.data.by, label: l.label, clientId: l.id, form: "", sheet: l.sheet, last: l.last, held: 24 * 60 * MIN, quiet: true, hand: !!l.data.hand }, e);
    else if (l.kind === "request") {
      got = entries.request(tx, { ...c, data: { ...l.data, via: "phone", status: l.rec.status, fulfilled_by: l.rec.fulfilled_by } });
      // its line in the log: the one from before, or none when net control's is there
      tx.findRecordsByFilter("event_logs", "event_id = {:e} && message_type = 'Resource Request' && type = 'system_event'", "-@rowid", 1, 0, { e: eventId }).forEach((x) => { if (got.id && !got.joined && l.log && (!last || x.id !== last.id) && x.id !== l.log) { set("event_logs", l.log, "content", x.getString("content")); remove("event_logs", x.id); } });
      if (l.log && (got.joined || got.review)) remove("event_logs", l.log);
      const r = got.joined ? find(tx, "resource_requests", got.id) : null;
      // what was done with it here
      if (r && l.rec.status !== "Pending" && r.getString("status") === "Pending") { set("resource_requests", r.id, "status", l.rec.status); set("resource_requests", r.id, "fulfilled_by", l.rec.fulfilled_by); }
      if (r && l.rec.acknowledged === "true" && !r.getBool("acknowledged")) { set("resource_requests", r.id, "acknowledged", 1); set("resource_requests", r.id, "acknowledged_by", l.rec.acknowledged_by); }
      if (got.id && got.id !== l.old) run("UPDATE resource_requests SET duplicate_of = {:n} WHERE duplicate_of = {:o} AND event_id = {:e}", { n: got.id, o: l.old, e: eventId });
    } else got = entries.message(tx, { ...c, data: { content: l.data.content || l.rec.content, from_callsign: l.rec.from_callsign, from_station: l.rec.from_station, to_station: l.rec.to_station, priority: l.rec.priority, message_type: l.rec.message_type, acknowledged: l.rec.acknowledged === "true", acknowledged_by: l.rec.acknowledged_by } });
    if (got.review) out.review++; else if (got.joined) out.joined++;
    else if (got.id) { const t = { bib: "participant_status_updates", request: "resource_requests", log: "event_logs" }[l.kind]; if (l.created) set(t, got.id, "created_date", l.created); if (l.rec.acknowledged === "true") { set(t, got.id, "acknowledged", 1); set(t, got.id, "acknowledged_by", l.rec.acknowledged_by); } }
    if (got.participant_id) touched[got.participant_id] = true;
    if (l.sheet) sheetsDone[l.sheet] = true;
  });
  Object.keys(sheetsDone).forEach((s) => { out.review += review.leftOver(tx, eventId, s); });

  // ---- 5. what follows from it
  const ev = tx.findRecordById("events", eventId);
  if (course || (w.rows.events && w.rows.events.changed.length)) tracking.recomputeEvent(tx, eventId); else Object.keys(touched).forEach((id) => tracking.recompute(tx, id));
  tx.save(ev);                                                       // also tells the pages that are open
  fresh.forEach(([c, id]) => { try { require(`${__hooks}/lib/alerts.js`).consider(tx, tx.findRecordById(c, id)); } catch (err) { console.log("[ecs] alerts:", String(err)); } });
  return out;
}

module.exports = { merge };
