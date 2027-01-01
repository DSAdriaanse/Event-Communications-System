// A second ECS (a Raspberry Pi at net control, say) that keeps a copy of events from this one.
//
//   main server     an admin makes a key, and switches events on (events.backup). It only answers: it never calls the backup server.
//   backup server   has the address and the key, and asks every few minutes. What changed is fetched as a whole event, never in parts.
//
// A copy is one query on the main server, so all of it is from the same moment, with a checksum. The backup server puts it into its own
// database in one transaction, reads it back, and keeps it only when the checksum is the same. Otherwise the copy from before stays.
// Nobody can change a copy there (guard). Times shown with a copy are those of the main server: a Pi without internet may have a wrong clock.
//
// Go local: net control works on its copy while the main server is gone. Copying that event stops, so nothing overwrites the work. One backup
// server is meant for that (events.backup_primary). A spare can follow it: then it copies the event from there as long as net control works there.

const VERSION = 1;
const OWN = { events: ["report_key", "ai_key", "backup", "backup_primary"] };           // every server has its own: they open an event without a sign-in
const LATEST = 3, HOURS = 12;                                         // older copies that are kept: the last ones, and one of each hour
const BUSY = "ecs_backup_busy", BUSY_MS = 15 * 60000, MINUTE = 60000;

const transfer = () => require(`${__hooks}/lib/transfer.js`);
const iso = (ms) => new Date(ms === undefined ? Date.now() : ms).toISOString();
const one = (app, col, filter, bind) => app.findRecordsByFilter(col, filter, "", 1, 0, bind)[0] || null;

function setting(key) { const r = one($app, "backup_settings", "key = {:k}", { k: key }); return r ? JSON.parse(r.getString("value") || "null") : null; }
function keep(key, value) {
  const r = one($app, "backup_settings", "key = {:k}", { k: key }) || new Record($app.findCollectionByNameOrId("backup_settings"));
  r.set("key", key); r.set("value", JSON.stringify(value));
  $app.save(r);
}

// ------------------------------------------------------------------------------ an event as text, the same on both servers

const columns = (app, n) => [...app.findCollectionByNameOrId(n).fields.fieldNames()].filter((k) => (OWN[n] || []).indexOf(k) < 0).sort();
const idOf = (n) => (n === "events" ? "id" : "event_id");

/** { columns: { collection: [name] }, rows: { collection: "[[value, ...], ...]" }, digest } */
function snapshot(app, eventId) {
  const names = ["events"].concat(transfer().collections(app)), cols = {}, rows = {}, out = arrayOf(new DynamicModel({ c: "", v: "" }));
  names.forEach((n) => { cols[n] = columns(app, n); });
  app.db().newQuery(names.map((n) => `SELECT '${n}' AS c, (SELECT '[' || IFNULL(GROUP_CONCAT(j, ','), '') || ']' FROM (SELECT json_array(${cols[n].map((k) => `\`${k}\``).join(", ")}) AS j FROM \`${n}\` WHERE ${idOf(n)} = {:e} ORDER BY id)) AS v`).join(" UNION ALL "))
    .bind({ e: eventId }).all(out);
  out.forEach((r) => { rows[r.c] = r.v; });
  return { columns: cols, rows, digest: digest(names, rows) };
}
const digest = (names, rows) => $security.sha256([...names].sort().map((n) => `${n}\n${rows[n]}`).join("\n"));

const fileFields = (app, n) => app.findCollectionByNameOrId(n).fields.filter((f) => f.type() === "file").map((f) => f.name);
const pathOf = (app, f) => `${app.findCollectionByNameOrId(f.c).baseFilesPath()}/${f.id}/${f.name}`;
/** The files in a snapshot: [{ c, id, name }] */
function filesIn(app, s) {
  const out = [];
  Object.keys(s.columns).forEach((c) => {
    const fields = fileFields(app, c);
    if (fields.length) JSON.parse(s.rows[c]).forEach((r) => fields.forEach((k) => { const name = r[s.columns[c].indexOf(k)]; if (name) out.push({ c, id: r[s.columns[c].indexOf("id")], name }); }));
  });
  return out;
}
function withFiles(fn) { const fs = $app.newFilesystem(); try { return fn(fs); } finally { fs.close(); } }
const sizeOf = (fs, path) => { try { return Number(fs.attributes(path).size); } catch (_) { return -1; } };

// ------------------------------------------------------------------------------ the main server answers

// Every backup server has a key of its own, so that one that is lost can be shut out without the others.
const KEYS = 20, seenOf = (id) => `seen:${id}`;
/** [{ id, name, hash, hint, made }] */
function keys() {
  const list = setting("keys"), old = list ? null : setting("key");        // from before there could be more than one
  return list || (old ? [{ id: "first", name: "Backup server", ...old }] : []);
}
/** The key that came with the request. */
function keyed(e) {
  const sent = String(e.request.header.get("Authorization") || "").replace(/^Bearer /, ""), hash = sent ? $security.sha256(sent) : "", k = hash && keys().find((x) => $security.equal(hash, x.hash));
  if (!k) throw new UnauthorizedError("This backup key is not valid.");
  return k;
}
/** Switched on, or net control works on it here and a spare follows. */
function offered(id) {
  const ev = one($app, "events", "id = {:i}", { i: id }), row = ev ? rowOf($app, id) : null, local = !!row && row.getString("state") === "local";
  if (!ev || (!ev.getBool("backup") && !local)) throw new ForbiddenError("This event is not switched on for the backup server.");
  return { ev, local: local ? row : null };
}

/** GET /api/ecs/backup/events: [{ id, name, primary: name of the backup server that is meant for net control, mine: whether that is the one that asks, local }] */
function events(e) {
  const me = keyed(e), all = keys(), list = $app.findRecordsByFilter("events", "backup = true", "name", 0, 0).map((r) => {
    const first = all.find((k) => k.id === r.getString("backup_primary"));
    return { id: r.id, name: r.getString("name"), primary: first ? first.name : "", mine: first ? first.id === me.id : all.length === 1 };
  });
  $app.findRecordsByFilter("backup_copies", "state = 'local'", "", 0, 0).forEach((r) => list.push({ id: r.getString("event_id"), name: r.getString("name"), primary: "", mine: false, local: { at: r.getString("local_at"), by: r.getString("local_by") } }));
  return e.json(200, { ecs_backup: VERSION, time: iso(), events: list });
}

/** GET /api/ecs/backup/event?id=&have=<digest>&base=: { same } or all of it. base: what net control started from, when the spare does not have that yet */
function event(e) {
  keyed(e);
  const q = e.request.url.query(), id = String(q.get("id") || "");
  const { local } = offered(id), first = local && local.getString("base") !== String(q.get("base") || "") ? one($app, "backup_older", "id = {:i}", { i: local.getString("base") }) : null;
  const more = local ? { local: { at: local.getString("local_at"), by: local.getString("local_by"), base: local.getString("base"), ...(first ? { first: { at: first.getString("at"), records: first.getInt("records"), data: first.getString("data") } } : {}) } } : {};
  const time = iso(), s = snapshot($app, id);                          // the time from before: nothing that was entered by then is missing
  if (s.digest === String(q.get("have") || "")) return e.json(200, { ecs_backup: VERSION, time, same: true, ...more });
  const lists = {};
  require(`${__hooks}/lib/lists.js`).all().forEach((l) => { lists[l.key] = l.items; });
  const files = withFiles((fs) => filesIn($app, s).map((f) => ({ ...f, size: sizeOf(fs, pathOf($app, f)) })).filter((f) => f.size >= 0));
  return e.json(200, { ecs_backup: VERSION, time, ...s, lists, files, ...more });
}

/** GET /api/ecs/backup/file?event=&c=&id=&name= */
function file(e) {
  keyed(e);
  const q = e.request.url.query(), f = { c: String(q.get("c") || ""), id: String(q.get("id") || ""), name: String(q.get("name") || "") }, { ev } = offered(String(q.get("event") || ""));
  const rec = transfer().collections($app).indexOf(f.c) < 0 ? null : one($app, f.c, "id = {:i} && event_id = {:e}", { i: f.id, e: ev.id });
  if (!rec || !fileFields($app, f.c).some((k) => rec.getString(k) === f.name)) throw new NotFoundError("There is no such file.");
  return withFiles((fs) => { fs.serve(e.response, e.request, pathOf($app, f), "file"); });
}

/** POST /api/ecs/backup/done { server, every, copies: [{ id, at, state, why }] }: how it went, to show it here too */
function done(e) {
  const k = keyed(e), b = e.requestInfo().body || {}, copies = {}, was = setting(seenOf(k.id)), server = String(b.server || "").slice(0, 40);
  (Array.isArray(b.copies) ? b.copies : []).slice(0, 200).forEach((c) => { copies[String(c.id).slice(0, 40)] = { at: String(c.at || "").slice(0, 40), since: String(c.since || "").slice(0, 40), state: String(c.state || "").slice(0, 20), why: String(c.why || "").slice(0, 300) }; });
  // two servers with one key: then this says nothing about either of them
  keep(seenOf(k.id), { at: iso(), every: Number(b.every) || 5, server, shared: was && was.server !== server ? iso() : (was && was.shared) || "", copies });
  return e.json(200, { ok: true });
}

// ------------------------------------------------------------------------------ the backup server asks

const LAN = /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^/:]+\.local(?=[:/]|$))/i;
const host = (url) => url.replace(/^https?:\/\//i, "");

function call(src, path, body, seconds) {
  let r;
  try { r = $http.send({ url: src.url + path, method: body ? "POST" : "GET", timeout: seconds || 30, headers: { Authorization: `Bearer ${src.key}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch (err) { console.log("[ecs] backup:", String(err)); throw new Error(`${host(src.url)} does not answer.`); }
  if (r.statusCode === 401) throw new Error("The main server does not accept this key.");
  if (r.statusCode === 404 && path.indexOf("/file") < 0) throw new Error("The main server has an older version of ECS. Update it first.");
  if (r.statusCode !== 200) throw new Error((r.json && r.json.message) || `${host(src.url)} answered ${r.statusCode}.`);
  return r;
}
function ask(src, path, body, seconds) {
  const v = call(src, path, body, seconds).json;                       // the sign-in page of a hotspot answers 200 too
  if (!v || (!body && v.ecs_backup === undefined)) throw new Error(`The answer from ${host(src.url)} was cut off, or it is not an ECS.`);
  if (!body && v.ecs_backup !== VERSION) throw new Error(OTHER);
  return v;
}
const OTHER = "The two servers have a different version of ECS. Update both; until then the last copy stays.";

const count = (rows) => { const n = new DynamicModel({ n: 0 }); let all = 0; Object.keys(rows).forEach((c) => { $app.db().newQuery("SELECT json_array_length({:t}) AS n").bind({ t: rows[c] }).one(n); all += n.n; }); return all; };

/** Waits for an admin: throw { hold } */
const hold = (why) => { const err = new Error(why); err.hold = true; throw err; };

const LOCAL = "Net control works here now.";
/** One event, from src, into its row of backup_copies. Saves the row only together with a new copy; the caller does the rest (put). */
function copyOne(src, ev, row) {
  const here = one($app, "events", "id = {:i}", { i: ev.id }), known = !!row.getString("copied_at") && !!here;
  const p = ask(src, `/api/ecs/backup/event?id=${ev.id}&have=${known ? row.getString("digest") : ""}&base=${row.getString("base")}`, null, 300);
  const follow = p.local || null;
  row.set("at", p.time); row.set("source", follow ? "follow" : ""); row.set("local_at", follow ? follow.at : ""); row.set("local_by", follow ? follow.by : "");
  if (!follow) row.set("base", "");
  if (p.same && !(follow && follow.first)) return;
  if (!p.same) {
    const names = ["events"].concat(transfer().collections($app));
    if (Object.keys(p.columns).length !== names.length || names.some((n) => JSON.stringify(p.columns[n]) !== JSON.stringify(columns($app, n)))) throw new Error(OTHER);
    if (digest(names, p.rows) !== p.digest) throw new Error("The copy did not arrive whole.");
    const records = count(p.rows), before = row.getInt("records"), allowed = row.getBool("allowed");
    if (here && !known && !allowed) hold("This server already has this event, and not as a copy. Taking the copy replaces it.");
    if (known && before > 20 && records < before / 2 && !allowed) hold(`The event on ${host(src.url)} went from ${before} records to ${records}.`);
    withFiles((fs) => p.files.forEach((f) => {
      const path = pathOf($app, f);                                    // a file never changes under the same name, so one that is here is the same
      if (sizeOf(fs, path) === f.size) return;
      const r = call(src, `/api/ecs/backup/file?event=${ev.id}&c=${f.c}&id=${f.id}&name=${encodeURIComponent(f.name)}`, null, 300);
      if (r.body.length !== f.size) throw new Error(`The file ${f.name} did not arrive whole.`);
      fs.upload(r.body, path);
    }));
    row.set("records", records);
  }
  const pin = here ? here.getString("pin") : "";
  $app.runInTransaction((tx) => {
    // somebody may have gone local while this was on its way
    if (isLocal(tx, ev.id)) throw new Error(LOCAL);
    if (!p.same) {
      const names = ["events"].concat(transfer().collections(tx)), reportKey = here ? here.getString("report_key") : "";
      transfer().allow(tx, p.lists || {});
      names.forEach((n) => {
        tx.db().newQuery(`DELETE FROM \`${n}\` WHERE ${idOf(n)} = {:e}`).bind({ e: ev.id }).execute();
        const cols = p.columns[n];
        tx.db().newQuery(`INSERT INTO \`${n}\` (${cols.map((k) => `\`${k}\``).join(", ")}) SELECT ${cols.map((_, i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each({:t})`).bind({ t: p.rows[n] }).execute();
      });
      if (snapshot(tx, ev.id).digest !== p.digest) throw new Error("The copy was not the same after saving it.");
      const now = tx.findRecordById("events", ev.id);
      tx.db().newQuery("UPDATE events SET report_key = {:k} WHERE id = {:e}").bind({ e: ev.id, k: reportKey && now.getString("pin") === pin ? reportKey : $security.randomString(32) }).execute();
      row.set("copied_at", p.time); row.set("digest", p.digest); row.set("name", now.getString("name")); row.set("allowed", false);
      keepCopy(tx, { event_id: ev.id, at: p.time, records: row.getInt("records"), files: p.files, data: JSON.stringify({ columns: p.columns, rows: p.rows, lists: p.lists }) });
    }
    if (follow && follow.first) {
      tx.db().newQuery("DELETE FROM backup_older WHERE event_id = {:e} AND kind = 'base'").bind({ e: ev.id }).execute();
      keepCopy(tx, { id: follow.base, event_id: ev.id, kind: "base", files: [], ...follow.first });
      row.set("base", follow.base);
    }
    row.set("state", follow ? "follow" : "ok"); row.set("why", "");
    tx.save(row);
  });
  if (here && one($app, "events", "id = {:i}", { i: ev.id }).getString("pin") !== pin) require(`${__hooks}/lib/auth.js`).revokeSessions("event", ev.id);
  prune(ev.id);
}

function keepCopy(tx, values) {
  const r = new Record(tx.findCollectionByNameOrId("backup_older"));
  Object.keys(values).forEach((k) => r.set(k, values[k]));
  tx.save(r);
  return r;
}

const older = (eventId) => { const l = arrayOf(new DynamicModel({ id: "", at: "", records: 0, files: "", kind: "" })); $app.db().newQuery("SELECT id, at, records, files, kind FROM backup_older WHERE event_id = {:e} ORDER BY at DESC, id").bind({ e: eventId }).all(l); return l.map((x) => ({ id: x.id, at: x.at, records: x.records, kind: x.kind, files: JSON.parse(x.files || "[]") || [] })); };

/** Older copies that are not needed anymore, and files that no copy has. */
function prune(eventId) {
  const all = older(eventId), list = all.filter((c) => !c.kind), hours = {}, go = [], stay = {};
  all.filter((c) => c.kind).forEach((c) => c.files.forEach((f) => { stay[`${f.c}/${f.id}/${f.name}`] = true; }));
  const newest = list.length ? Date.parse(list[0].at) : 0;
  list.forEach((c, i) => {
    const hour = c.at.slice(0, 13), fresh = !hours[hour] && newest - Date.parse(c.at) < HOURS * 60 * MINUTE;
    hours[hour] = true;
    if (i < LATEST || fresh) c.files.forEach((f) => { stay[`${f.c}/${f.id}/${f.name}`] = true; }); else go.push(c);
  });
  dropCopies(go, stay);
}
function dropCopies(list, stay) {
  if (!list.length) return;
  withFiles((fs) => list.forEach((c) => {
    c.files.forEach((f) => { if (!stay[`${f.c}/${f.id}/${f.name}`]) try { fs.delete(pathOf($app, f)); } catch (_) { /* gone */ } });
    $app.db().newQuery("DELETE FROM backup_older WHERE id = {:i}").bind({ i: c.id }).execute();
  }));
}

/** Save how it went with a copy. Never over the state of an event that somebody opened for work meanwhile. */
function put(row, state, why) {
  $app.runInTransaction((tx) => {
    const now = row.isNew() ? rowOf(tx, row.getString("event_id")) : one(tx, "backup_copies", "id = {:i}", { i: row.id });
    if (now && now.getString("state") === "local") return;
    if (row.getString("state") === state && row.getString("why") === why && now && ["at", "primary", "mine", "source", "local_at"].every((k) => now.getString(k) === row.getString(k))) return;
    row.set("state", state); row.set("why", why);
    tx.save(row);
  });
}
const fresh = (ev) => { const r = rowOf($app, ev.id) || new Record($app.findCollectionByNameOrId("backup_copies")); if (r.isNew()) { r.set("event_id", ev.id); r.set("name", ev.name); } return r; };

/** One event from one server. Returns what went wrong, or "". */
function tryCopy(src, ev) {
  let row = fresh(ev);
  const meant = () => { if (src.main) { row.set("primary", ev.primary || ""); row.set("mine", !!ev.mine); } };
  if (row.getString("state") === "local") { if (row.getString("primary") !== ev.primary || row.getBool("mine") !== !!ev.mine) { meant(); $app.save(row); } return ""; }
  meant();
  try { copyOne(src, ev, row); put(row, row.getString("source") === "follow" ? "follow" : "ok", ""); return ""; }
  catch (err) {
    const why = String(err.message || err).slice(0, 900);
    if (why === LOCAL) return "";
    console.log(`[ecs] backup: ${ev.id}: ${String(err)}`);
    row = fresh(ev); meant();                                          // not the values of a copy that was not kept
    put(row, err.hold ? "hold" : row.getString("source") === "follow" ? "lost" : "late", why);
    return err.hold ? "" : `${ev.name}: ${why}`;
  }
}

const report = (src, every, want) => {
  const rows = $app.findRecordsByFilter("backup_copies", "id != ''", "name", 0, 0).filter(want);
  ask(src, "/api/ecs/backup/done", { server: src.id, every, copies: rows.map((r) => ({ id: r.getString("event_id"), at: r.getString("copied_at") ? r.getString("at") : "", since: r.getString("local_at"), state: r.getString("state"), why: r.getString("why") })) });
};

/** All events that are switched on. Never throws: what went wrong is kept, and shown. nearOnly: only look at the server that is followed */
function round(nearOnly) {
  const set = setting("source");
  if (!set || !set.on) return;
  const src = { ...set, main: true }, near = set.follow && set.follow.url ? { ...set.follow, id: set.id } : null;
  const busy = $app.store().get(BUSY);
  if (busy && Date.now() - busy < BUSY_MS) return;
  $app.store().set(BUSY, Date.now());
  try {
    const was = setting("round") || {}, rows = () => $app.findRecordsByFilter("backup_copies", "id != ''", "name", 0, 0);
    let list = null, problem = "", followed = {}, nearProblem = "";

    // where net control works comes first: then that is the event, not what the main server has
    if (near) {
      try {
        ask(near, "/api/ecs/backup/events").events.filter((ev) => ev.local && /^[a-zA-Z0-9]{1,40}$/.test(ev.id)).forEach((ev) => { followed[ev.id] = true; nearProblem = tryCopy(near, ev) || nearProblem; });
        // it is over there: back to the main server's
        rows().filter((r) => r.getString("source") === "follow" && !followed[r.getString("event_id")]).forEach((r) => { r.set("source", ""); r.set("local_at", ""); r.set("local_by", ""); r.set("digest", ""); put(r, "late", "Net control is not working on the other server anymore."); });
      } catch (err) {
        nearProblem = String(err.message || err);
        rows().filter((r) => r.getString("source") === "follow").forEach((r) => { followed[r.getString("event_id")] = true; put(r, "lost", `${nearProblem} Net control worked there.`); });
      }
    }

    if (nearOnly && !rows().some((r) => r.getString("state") === "late")) { keep("round", { ...was, near: nearProblem }); return; }
    try { list = ask(src, "/api/ecs/backup/events"); }
    catch (err) {
      problem = String(err.message || err);
      rows().forEach((r) => { if (["ok", "late"].indexOf(r.getString("state")) >= 0) put(r, "late", problem); });
    }
    if (list) {
      list.events.forEach((ev) => { if (/^[a-zA-Z0-9]{1,40}$/.test(ev.id) && !followed[ev.id]) problem = tryCopy(src, ev) || problem; });
      rows().forEach((r) => {
        if (followed[r.getString("event_id")] || list.events.some((ev) => ev.id === r.getString("event_id"))) return;
        if (r.getString("copied_at")) put(r, "off", "Not switched on anymore on the main server."); else $app.delete(r);
      });
      try { report(src, set.every, (r) => r.getString("state") !== "off"); } catch (err) { problem = problem || String(err.message || err); }
    }
    if (near && !nearProblem) try { report(near, set.every, (r) => r.getString("source") === "follow"); } catch (_) { /* shown there as quiet */ }
    // up: the main server answers since then, without a gap
    keep("round", { at: iso(), ok: problem ? was.ok || "" : iso(), problem, near: nearProblem, clock: list ? Math.round((Date.now() - Date.parse(list.time)) / 1000) : was.clock || 0, up: list ? was.up || iso() : "" });
  } finally { $app.store().remove(BUSY); }
}

/** Every minute: when it is time, or when the last round did not work. */
function tick() {
  const src = setting("source");
  if (!src || !src.on) return;
  const last = setting("round"), past = last ? Date.now() - Date.parse(last.at) : Infinity;
  // every minute while net control works here, to know when the main server is back. A server that is followed is also asked every minute
  const local = $app.findRecordsByFilter("backup_copies", "state = 'local'", "", 1, 0).length > 0;
  if (!last || last.problem || local || past < 0 || past >= src.every * MINUTE - 30000) round();
  else if (src.follow) round(true);
}

// ------------------------------------------------------------------------------ nobody changes a copy

const rowOf = (app, eventId) => one(app, "backup_copies", "event_id = {:e}", { e: eventId });
const isLocal = (app, eventId) => { const r = rowOf(app, eventId); return !!r && r.getString("state") === "local"; };
/** When this event came from another server: { at, copied_at, state, why, primary, mine, local: { at, by } while net control works on it here }. Else null. */
function copyOf(app, eventId) {
  let r;
  try { r = one(app, "backup_copies", "event_id = {:e} && copied_at != ''", { e: eventId }); }
  catch (err) { if (/no such table|no rows|missing or invalid collection/i.test(String(err))) return null; throw err; }      // a database that is still being set up
  if (!r) return null;
  const state = r.getString("state"), local = state === "local";
  return { at: r.getString("at"), copied_at: r.getString("copied_at"), state, why: r.getString("why"), primary: r.getString("primary"), mine: r.getBool("mine"), follow: r.getString("source") === "follow" ? r.getString("local_at") : "", local: local ? { at: r.getString("local_at"), by: r.getString("local_by") } : null };
}
function refuse(app, eventId) {
  const c = eventId && copyOf(app, eventId);
  if (c && !c.local) throw new ForbiddenError("This event is a copy from the main server. It can only be read here.");
}
function guard(app, rec) {
  const c = rec.collection();
  if (c.type !== "base") return;
  if (c.name === "events") return refuse(app, rec.id);
  if (c.name.indexOf("backup_") === 0 || !c.fields.getByName("event_id")) return;
  refuse(app, rec.getString("event_id"));
  if (!rec.isNew()) refuse(app, rec.original().getString("event_id"));
}
/** The event is deleted here: then it is no copy anymore, and the older ones go too. */
function forget(app, eventId) {
  app.db().newQuery("DELETE FROM backup_copies WHERE event_id = {:e}").bind({ e: eventId }).execute();
}

// ------------------------------------------------------------------------------ net control works here

/** POST /api/ecs/backup/local { eventId, take, by }: open the copy for work. take: although another server is meant for it */
function goLocal(e) {
  const b = e.requestInfo().body || {}, id = String(b.eventId || "");
  require(`${__hooks}/lib/tracking.js`).access(e, id);
  const by = String(b.by || "").trim().toUpperCase().slice(0, 40) || e.auth.getString("label");
  $app.runInTransaction((tx) => {
    const row = rowOf(tx, id);
    if (!row || !row.getString("copied_at")) throw new BadRequestError("This event is not a copy.");
    if (row.getString("state") === "local") return;                    // somebody else just did
    if (!b.take && (!row.getBool("mine") || row.getString("source") === "follow")) throw new ApiError(409, "Another server is meant for this.");
    const inherited = row.getString("source") === "follow" ? row.getString("base") : "", from = row.getString("local_at"), at = row.getString("at");
    if (!inherited) {
      const s = snapshot(tx, id), lists = {};
      require(`${__hooks}/lib/lists.js`).all().forEach((l) => { lists[l.key] = l.items; });
      tx.db().newQuery("DELETE FROM backup_older WHERE event_id = {:e} AND kind = 'base'").bind({ e: id }).execute();
      row.set("base", keepCopy(tx, { event_id: id, kind: "base", at, records: row.getInt("records"), files: withFiles((fs) => filesIn(tx, s).map((f) => ({ ...f, size: sizeOf(fs, pathOf(tx, f)) }))), data: JSON.stringify({ columns: s.columns, rows: s.rows, lists }) }).id);
    }
    row.set("state", "local"); row.set("why", ""); row.set("source", ""); row.set("local_at", iso()); row.set("local_by", by);
    tx.save(row);
    const tz = tx.findRecordById("events", id).getString("timezone") || "America/Phoenix", fmt = require(`${__hooks}/lib/tz.js`).fmtTz;
    require(`${__hooks}/lib/entries.js`).log(tx, id, e.auth.getString("label"), { from_callsign: by, content: `[Net control] Working on the backup server from now on, with the event as of ${fmt(at, tz)}.${inherited ? ` Taken over from the server where net control worked since ${fmt(from, tz)}.` : ""}` });
  });
  return e.json(200, { ok: true });
}

/** POST /api/ecs/backup/drop { eventId }: stop working here and copy again. What was done here is kept as an event file only. Admins */
function drop(e) {
  admin(e);
  const id = String((e.requestInfo().body || {}).eventId || "");
  $app.runInTransaction((tx) => {
    const row = rowOf(tx, id);
    if (!row || row.getString("state") !== "local") throw new BadRequestError("Nobody works on this event here.");
    const s = snapshot(tx, id), lists = {};
    require(`${__hooks}/lib/lists.js`).all().forEach((l) => { lists[l.key] = l.items; });
    keepCopy(tx, { event_id: id, kind: "work", at: iso(), records: count(s.rows), files: withFiles((fs) => filesIn(tx, s).map((f) => ({ ...f, size: sizeOf(fs, pathOf(tx, f)) }))), data: JSON.stringify({ columns: s.columns, rows: s.rows, lists }) });
    tx.db().newQuery("DELETE FROM backup_older WHERE event_id = {:e} AND kind = 'base'").bind({ e: id }).execute();
    ["base", "local_at", "local_by", "digest"].forEach((k) => row.set(k, ""));
    row.set("state", "late"); row.set("why", "Waiting for a new copy from the main server.");
    tx.save(row);
  });
  round();
  return status(e);
}

/** GET /api/ecs/backup/net?eventId=: on the main server, for everybody on the event: { state: "" | "local" | "quiet", since }. On the backup server: { up, clock } */
function net(e) {
  const id = String(e.request.url.query().get("eventId") || "");
  require(`${__hooks}/lib/tracking.js`).access(e, id);
  if (rowOf($app, id)) { const last = setting("round") || {}; return e.json(200, { state: "", since: "", up: last.up || "", clock: last.clock || 0 }); }
  const ev = one($app, "events", "id = {:i} && backup = true && status = 'Active'", { i: id });
  let out = { state: "", since: "" };
  if (ev) {
    const all = keys().map((k) => ({ id: k.id, seen: setting(seenOf(k.id)) })).filter((k) => k.seen && k.seen.copies[id]), old = (s) => Date.now() - Date.parse(s.at) > (3 * s.every + 1) * MINUTE;
    const local = all.find((k) => k.seen.copies[id].state === "local"), first = all.find((k) => k.id === ev.getString("backup_primary"));
    if (local) out = { state: "local", since: local.seen.copies[id].since };
    else if (first && old(first.seen)) out = { state: "quiet", since: first.seen.at };
  }
  return e.json(200, out);
}

/** The switch on the main server, while net control works on a copy: then its work could not come back. */
function keepOn(rec) {
  if (!rec.original().getBool("backup") || rec.getBool("backup")) return;
  if (keys().some((k) => { const seen = setting(seenOf(k.id)); return seen && seen.copies[rec.id] && seen.copies[rec.id].state === "local"; })) throw new BadRequestError("Net control works on the backup server now. This can be switched off when that is over.");
}

const forgetOlder = (eventId) => dropCopies(older(eventId), {});

// ------------------------------------------------------------------------------ ECS Configuration

const admin = (e) => { if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only."); };

/** GET /api/ecs/backup/status */
function status(e) {
  admin(e);
  const list = keys(), src = setting("source");
  return e.json(200, {
    now: iso(),
    main: list.length ? { keys: list.map((k) => ({ id: k.id, name: k.name, hint: k.hint, made: k.made, seen: setting(seenOf(k.id)) })), events: $app.findRecordsByFilter("events", "backup = true", "name", 0, 0).map((r) => ({ id: r.id, name: r.getString("name"), primary: r.getString("backup_primary") })) } : null,
    source: src ? { on: src.on, url: src.url, hint: src.key.slice(-4), every: src.every, follow: src.follow && src.follow.url ? { url: src.follow.url, hint: src.follow.key.slice(-4) } : null } : null,
    round: src ? setting("round") : null,
    copies: $app.findRecordsByFilter("backup_copies", "id != ''", "name", 0, 0).map((r) => ({ id: r.getString("event_id"), name: r.getString("name"), at: r.getString("copied_at") ? r.getString("at") : "", state: r.getString("state"), why: r.getString("why"), records: r.getInt("records"), since: r.getString("local_at"), by: r.getString("local_by"), older: older(r.getString("event_id")).filter((c) => c.kind !== "base").map((c) => ({ id: c.id, at: c.at, records: c.records, kind: c.kind })) })),
  });
}

/** POST /api/ecs/backup/key { name }: a key for one more backup server, shown this once. { revoke: id }: take one back */
function key(e) {
  admin(e);
  const b = e.requestInfo().body || {}, list = keys();
  if (b.revoke) {
    keep("keys", list.filter((k) => k.id !== b.revoke));
    const seen = one($app, "backup_settings", "key = {:k}", { k: seenOf(String(b.revoke)) });
    if (seen) $app.delete(seen);
    return status(e);
  }
  const name = String(b.name || "").trim();
  if (!name || name.length > 40) throw new BadRequestError("Give the backup server a name of at most 40 characters.");
  if (list.some((k) => k.name.toLowerCase() === name.toLowerCase())) throw new BadRequestError(`There is a key for "${name}" already. Take that one back first, or use another name.`);
  if (list.length >= KEYS) throw new BadRequestError(`There can be ${KEYS} keys.`);
  const k = $security.randomString(48);
  keep("keys", [...list, { id: $security.randomString(12), name, hash: $security.sha256(k), hint: k.slice(-4), made: iso() }]);
  return e.json(200, { key: k });
}

/** An address and a key as somebody entered them. was: what is there already, for an empty key */
function target(b, was) {
  const url = String(b.url || "").trim().replace(/\/+$/, ""), key = String(b.key || "").trim() || (was && url === was.url ? was.key : "") || "";
  if (!/^https?:\/\/[a-z0-9.\-\[\]:]+$/i.test(url)) throw new BadRequestError("The address looks like https://ecs.example.org, without anything after it.");
  if (!/^https:/i.test(url) && !LAN.test(url)) throw new BadRequestError("Use https. Without it, the key and the PINs could be read on the way.");
  if (!key) throw new BadRequestError("Paste the key from that server.");
  if (keys().some((x) => $security.equal($security.sha256(key), x.hash))) throw new BadRequestError("This is a key of this server itself. It goes on the other one.");
  return { url, key };
}

/** POST /api/ecs/backup/source { on, url, key, every, follow: { url, key } }: key "" keeps the one that is there. follow.url "": no other backup server */
function source(e) {
  admin(e);
  const b = e.requestInfo().body || {}, old = setting("source") || {}, every = Math.round(Number(b.every) || 5), f = b.follow || {};
  if (!b.on) {
    if ($app.findRecordsByFilter("backup_copies", "state = 'local'", "", 1, 0).length) throw new BadRequestError("Net control works on this server now.");
    if (old.url) keep("source", { ...old, on: false });
    return status(e);
  }
  const main = target(b, old);
  if (every < 1 || every > 60) throw new BadRequestError("Every 1 to 60 minutes.");
  const follow = f.url ? target(f, old.follow) : null;
  if (follow && follow.url === main.url) throw new BadRequestError("The other backup server has another address than the main server.");
  keep("source", { on: true, id: old.id || $security.randomString(20), ...main, every, follow });
  round();
  return status(e);
}

/** POST /api/ecs/backup/run { allow: event id }: now. allow: take the copy that waits for an admin */
function run(e) {
  admin(e);
  const r = one($app, "backup_copies", "event_id = {:e} && state = 'hold'", { e: String((e.requestInfo().body || {}).allow || "") });
  if (r) { r.set("allowed", true); $app.save(r); }
  // the server that was followed is gone for good, and its work is not wanted
  const l = one($app, "backup_copies", "event_id = {:e} && state = 'lost'", { e: String((e.requestInfo().body || {}).leave || "") }), src = setting("source");
  if (l && src) { l.set("source", ""); l.set("local_at", ""); l.set("digest", ""); l.set("allowed", true); put(l, "late", "Waiting for a new copy from the main server."); keep("source", { ...src, follow: null }); }
  round();
  return status(e);
}

/** GET /api/ecs/backup/older?id=: one of the older copies, as lib/transfer.js gives an event, with all records */
function olderOne(e) {
  admin(e);
  const r = one($app, "backup_older", "id = {:i}", { i: String(e.request.url.query().get("id") || "") });
  if (!r) throw new NotFoundError("This copy is not kept anymore.");
  const d = JSON.parse(r.getString("data")), names = Object.keys(d.columns).filter((n) => n !== "events"), records = {}, order = transfer().collections($app);
  const read = (n) => {
    const types = {};
    $app.findCollectionByNameOrId(n).fields.forEach((f) => { types[f.name] = f.type(); });
    return JSON.parse(d.rows[n]).map((row) => {
      const out = {};
      d.columns[n].forEach((k, i) => {
        const v = row[i], t = types[k];
        if (t === "number") out[k] = Number(v) || 0;
        else if (t === "bool") out[k] = !!v;
        else if (t === "json") { try { out[k] = v === null || v === "" ? null : typeof v === "string" ? JSON.parse(v) : v; } catch (_) { out[k] = null; } }
        else if (t === "file") out[k] = v ? transfer().fileOf($app, `${$app.findCollectionByNameOrId(n).baseFilesPath()}/${row[d.columns[n].indexOf("id")]}`, v) : null;
        else if (t) out[k] = v === null ? "" : String(v);
      });
      return out;
    });
  };
  names.forEach((n) => { records[n] = read(n); });
  const fields = { events: [...$app.findCollectionByNameOrId("events").fields.fieldNames()].filter((k) => OWN.events.indexOf(k) < 0) };
  names.forEach((n) => { fields[n] = [...$app.findCollectionByNameOrId(n).fields.fieldNames()]; });
  return e.json(200, { head: { format: "ecs-event", version: transfer().VERSION, exported_at: r.getString("at"), event: read("events")[0], collections: order.filter((n) => records[n]), fields, lists: d.lists }, records });
}

module.exports = { events, event, file, done, tick, goLocal, drop, net, keepOn, copyOf, refuse, guard, forget, forgetOlder, status, key, source, run, olderOne };
