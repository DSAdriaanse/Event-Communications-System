// A second ECS (a Raspberry Pi at net control, say) that keeps a copy of events from this one.
//
//   main server     an admin makes a key, and switches events on (events.backup). It only answers: it never calls the backup server.
//   backup server   has the address and the key, and asks every few minutes. What changed is fetched as a whole event, never in parts.
//
// A copy is one query on the main server, so all of it is from the same moment, with a checksum. The backup server puts it into its own
// database in one transaction, reads it back, and keeps it only when the checksum is the same. Otherwise the copy from before stays.
// Nobody can change a copy there (guard). Times shown with a copy are those of the main server: a Pi without internet may have a wrong clock.

const VERSION = 1;
const OWN = { events: ["report_key", "ai_key", "backup"] };           // every server has its own: they open an event without a sign-in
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
function offered(id) {
  const ev = one($app, "events", "id = {:i} && backup = true", { i: id });
  if (!ev) throw new ForbiddenError("This event is not switched on for the backup server.");
  return ev;
}

/** GET /api/ecs/backup/events */
function events(e) {
  keyed(e);
  return e.json(200, { ecs_backup: VERSION, time: iso(), events: $app.findRecordsByFilter("events", "backup = true", "name", 0, 0).map((r) => ({ id: r.id, name: r.getString("name") })) });
}

/** GET /api/ecs/backup/event?id=&have=<digest>: { same } or all of it */
function event(e) {
  keyed(e);
  const q = e.request.url.query(), id = String(q.get("id") || "");
  offered(id);
  const time = iso(), s = snapshot($app, id);                          // the time from before: nothing that was entered by then is missing
  if (s.digest === String(q.get("have") || "")) return e.json(200, { ecs_backup: VERSION, time, same: true });
  const lists = {};
  require(`${__hooks}/lib/lists.js`).all().forEach((l) => { lists[l.key] = l.items; });
  const files = withFiles((fs) => filesIn($app, s).map((f) => ({ ...f, size: sizeOf(fs, pathOf($app, f)) })).filter((f) => f.size >= 0));
  return e.json(200, { ecs_backup: VERSION, time, ...s, lists, files });
}

/** GET /api/ecs/backup/file?event=&c=&id=&name= */
function file(e) {
  keyed(e);
  const q = e.request.url.query(), f = { c: String(q.get("c") || ""), id: String(q.get("id") || ""), name: String(q.get("name") || "") }, ev = offered(String(q.get("event") || ""));
  const rec = transfer().collections($app).indexOf(f.c) < 0 ? null : one($app, f.c, "id = {:i} && event_id = {:e}", { i: f.id, e: ev.id });
  if (!rec || !fileFields($app, f.c).some((k) => rec.getString(k) === f.name)) throw new NotFoundError("There is no such file.");
  return withFiles((fs) => { fs.serve(e.response, e.request, pathOf($app, f), "file"); });
}

/** POST /api/ecs/backup/done { server, every, copies: [{ id, at, state, why }] }: how it went, to show it here too */
function done(e) {
  const k = keyed(e), b = e.requestInfo().body || {}, copies = {}, was = setting(seenOf(k.id)), server = String(b.server || "").slice(0, 40);
  (Array.isArray(b.copies) ? b.copies : []).slice(0, 200).forEach((c) => { copies[String(c.id).slice(0, 40)] = { at: String(c.at || "").slice(0, 40), state: String(c.state || "").slice(0, 20), why: String(c.why || "").slice(0, 300) }; });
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

/** One event. Resolves to the copy's record, which is saved by the caller. */
function copyOne(src, ev, row) {
  const here = one($app, "events", "id = {:i}", { i: ev.id }), known = !!row.getString("copied_at") && !!here;
  const p = ask(src, `/api/ecs/backup/event?id=${ev.id}&have=${known ? row.getString("digest") : ""}`, null, 300);
  if (p.same) { row.set("at", p.time); return; }
  const names = ["events"].concat(transfer().collections($app));
  if (Object.keys(p.columns).length !== names.length || names.some((n) => JSON.stringify(p.columns[n]) !== JSON.stringify(columns($app, n)))) throw new Error(OTHER);
  if (digest(names, p.rows) !== p.digest) throw new Error("The copy did not arrive whole.");
  const records = count(p.rows), before = row.getInt("records"), pin = here ? here.getString("pin") : "", allowed = row.getBool("allowed");
  if (here && !known && !allowed) hold("This server already has this event, and not as a copy. Taking the copy replaces it.");
  if (known && before > 20 && records < before / 2 && !allowed) hold(`The event on the main server went from ${before} records to ${records}.`);
  withFiles((fs) => p.files.forEach((f) => {
    const path = pathOf($app, f);                                      // a file never changes under the same name, so one that is here is the same
    if (sizeOf(fs, path) === f.size) return;
    const r = call(src, `/api/ecs/backup/file?event=${ev.id}&c=${f.c}&id=${f.id}&name=${encodeURIComponent(f.name)}`, null, 300);
    if (r.body.length !== f.size) throw new Error(`The file ${f.name} did not arrive whole.`);
    fs.upload(r.body, path);
  }));
  $app.runInTransaction((tx) => {
    const reportKey = here ? here.getString("report_key") : "";
    transfer().allow(tx, p.lists || {});
    names.forEach((n) => {
      tx.db().newQuery(`DELETE FROM \`${n}\` WHERE ${idOf(n)} = {:e}`).bind({ e: ev.id }).execute();
      const cols = p.columns[n];
      tx.db().newQuery(`INSERT INTO \`${n}\` (${cols.map((k) => `\`${k}\``).join(", ")}) SELECT ${cols.map((_, i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each({:t})`).bind({ t: p.rows[n] }).execute();
    });
    if (snapshot(tx, ev.id).digest !== p.digest) throw new Error("The copy was not the same after saving it.");
    const now = tx.findRecordById("events", ev.id);
    tx.db().newQuery("UPDATE events SET report_key = {:k} WHERE id = {:e}").bind({ e: ev.id, k: reportKey && now.getString("pin") === pin ? reportKey : $security.randomString(32) }).execute();
    row.set("at", p.time); row.set("copied_at", p.time); row.set("digest", p.digest); row.set("records", records); row.set("name", now.getString("name")); row.set("allowed", false);
    row.set("state", "ok"); row.set("why", "");
    tx.save(row);
    const old = new Record(tx.findCollectionByNameOrId("backup_older"));
    old.set("event_id", ev.id); old.set("at", p.time); old.set("records", records); old.set("files", p.files); old.set("data", JSON.stringify({ columns: p.columns, rows: p.rows, lists: p.lists }));
    tx.save(old);
  });
  if (here && one($app, "events", "id = {:i}", { i: ev.id }).getString("pin") !== pin) require(`${__hooks}/lib/auth.js`).revokeSessions("event", ev.id);
  prune(ev.id);
}

const older = (eventId) => { const l = arrayOf(new DynamicModel({ id: "", at: "", records: 0, files: "" })); $app.db().newQuery("SELECT id, at, records, files FROM backup_older WHERE event_id = {:e} ORDER BY at DESC, id").bind({ e: eventId }).all(l); return l.map((x) => ({ id: x.id, at: x.at, records: x.records, files: JSON.parse(x.files || "[]") || [] })); };

/** Older copies that are not needed anymore, and files that no copy has. */
function prune(eventId) {
  const list = older(eventId), hours = {}, go = [], stay = {};
  const newest = list.length ? Date.parse(list[0].at) : 0;
  list.forEach((c, i) => {
    const hour = c.at.slice(0, 13), fresh = !hours[hour] && newest - Date.parse(c.at) < HOURS * 60 * MINUTE;
    hours[hour] = true;
    if (i < LATEST || fresh) c.files.forEach((f) => { stay[`${f.c}/${f.id}/${f.name}`] = true; }); else go.push(c);
  });
  drop(go, stay);
}
function drop(list, stay) {
  if (!list.length) return;
  withFiles((fs) => list.forEach((c) => {
    c.files.forEach((f) => { if (!stay[`${f.c}/${f.id}/${f.name}`]) try { fs.delete(pathOf($app, f)); } catch (_) { /* gone */ } });
    $app.db().newQuery("DELETE FROM backup_older WHERE id = {:i}").bind({ i: c.id }).execute();
  }));
}

/** All events that are switched on. Never throws: what went wrong is kept, and shown. */
function round() {
  const src = setting("source");
  if (!src || !src.on) return;
  const busy = $app.store().get(BUSY);
  if (busy && Date.now() - busy < BUSY_MS) return;
  $app.store().set(BUSY, Date.now());
  try {
    const was = setting("round") || {}, rows = $app.findRecordsByFilter("backup_copies", "id != ''", "name", 0, 0), put = (row, state, why) => { if (row.getString("state") !== state || row.getString("why") !== why || row.getString("at") !== row.original().getString("at")) { row.set("state", state); row.set("why", why); $app.save(row); } };
    let list;
    try { list = ask(src, "/api/ecs/backup/events"); }
    catch (err) {
      const why = String(err.message || err);
      rows.forEach((r) => { if (["ok", "late"].indexOf(r.getString("state")) >= 0) put(r, "late", why); });
      keep("round", { at: iso(), ok: was.ok || "", problem: why, clock: was.clock || 0 });
      return;
    }
    const clock = Math.round((Date.now() - Date.parse(list.time)) / 1000);
    let problem = "";
    list.events.forEach((ev) => {
      if (!/^[a-zA-Z0-9]{1,40}$/.test(ev.id)) return;
      let row = rows.find((r) => r.getString("event_id") === ev.id);
      if (!row) { row = new Record($app.findCollectionByNameOrId("backup_copies")); row.set("event_id", ev.id); row.set("name", ev.name); rows.push(row); }
      try { copyOne(src, ev, row); put(row, "ok", ""); }
      catch (err) {
        // the record may hold values of a copy that was not kept
        const kept = row.isNew() ? null : one($app, "backup_copies", "id = {:i}", { i: row.id }), r = kept || new Record($app.findCollectionByNameOrId("backup_copies"));
        if (!kept) { r.set("event_id", ev.id); r.set("name", ev.name); }
        put(r, err.hold ? "hold" : "late", String(err.message || err).slice(0, 900));
        rows[rows.indexOf(row)] = r;
        if (!err.hold) problem = `${ev.name}: ${r.getString("why")}`;
        console.log(`[ecs] backup: ${ev.id}: ${String(err)}`);
      }
    });
    rows.forEach((r) => { if (!list.events.some((ev) => ev.id === r.getString("event_id"))) { if (r.getString("copied_at")) put(r, "off", "Not switched on anymore on the main server."); else if (!r.isNew()) $app.delete(r); } });
    try { ask(src, "/api/ecs/backup/done", { server: src.id, every: src.every, copies: rows.filter((r) => r.getString("state") !== "off").map((r) => ({ id: r.getString("event_id"), at: r.getString("copied_at") ? r.getString("at") : "", state: r.getString("state"), why: r.getString("why") })) }); }
    catch (err) { problem = problem || String(err.message || err); }
    keep("round", { at: iso(), ok: problem ? was.ok || "" : iso(), problem, clock });
  } finally { $app.store().remove(BUSY); }
}

/** Every minute: when it is time, or when the last round did not work. */
function tick() {
  const src = setting("source");
  if (!src || !src.on) return;
  const last = setting("round"), past = last ? Date.now() - Date.parse(last.at) : Infinity;
  if (!last || last.problem || past < 0 || past >= src.every * MINUTE - 30000) round();
}

// ------------------------------------------------------------------------------ nobody changes a copy

/** { at, state, why, from } when this event is a copy from another server, else null. */
function copyOf(app, eventId) {
  let r;
  try { r = one(app, "backup_copies", "event_id = {:e} && copied_at != ''", { e: eventId }); }
  catch (err) { if (/no such table|no rows|missing or invalid collection/i.test(String(err))) return null; throw err; }      // a database that is still being set up
  return r ? { at: r.getString("at"), copied_at: r.getString("copied_at"), state: r.getString("state"), why: r.getString("why") } : null;
}
function refuse(app, eventId) { if (eventId && copyOf(app, eventId)) throw new ForbiddenError("This event is a copy from the main server. It can only be read here."); }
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
const forgetOlder = (eventId) => drop(older(eventId), {});

// ------------------------------------------------------------------------------ ECS Configuration

const admin = (e) => { if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only."); };

/** GET /api/ecs/backup/status */
function status(e) {
  admin(e);
  const list = keys(), src = setting("source");
  return e.json(200, {
    now: iso(),
    main: list.length ? { keys: list.map((k) => ({ id: k.id, name: k.name, hint: k.hint, made: k.made, seen: setting(seenOf(k.id)) })), events: $app.findRecordsByFilter("events", "backup = true", "name", 0, 0).map((r) => ({ id: r.id, name: r.getString("name") })) } : null,
    source: src ? { on: src.on, url: src.url, hint: src.key.slice(-4), every: src.every } : null,
    round: src ? setting("round") : null,
    copies: $app.findRecordsByFilter("backup_copies", "id != ''", "name", 0, 0).map((r) => ({ id: r.getString("event_id"), name: r.getString("name"), at: r.getString("copied_at") ? r.getString("at") : "", state: r.getString("state"), why: r.getString("why"), records: r.getInt("records"), older: older(r.getString("event_id")).map((c) => ({ id: c.id, at: c.at, records: c.records })) })),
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

/** POST /api/ecs/backup/source { on, url, key, every }: key "" keeps the one that is there */
function source(e) {
  admin(e);
  const b = e.requestInfo().body || {}, old = setting("source") || {};
  const url = String(b.url || "").trim().replace(/\/+$/, ""), k = String(b.key || "").trim() || (url === old.url ? old.key : "") || "", every = Math.round(Number(b.every) || 5);
  if (!b.on) { if (old.url) keep("source", { ...old, on: false }); return status(e); }
  if (!/^https?:\/\/[a-z0-9.\-\[\]:]+$/i.test(url)) throw new BadRequestError("The address looks like https://ecs.example.org, without anything after it.");
  if (!/^https:/i.test(url) && !LAN.test(url)) throw new BadRequestError("Use https. Without it, the key and the PINs could be read on the way.");
  if (!k) throw new BadRequestError("Paste the key from the main server.");
  if (every < 1 || every > 60) throw new BadRequestError("Every 1 to 60 minutes.");
  if (keys().some((x) => $security.equal($security.sha256(k), x.hash))) throw new BadRequestError("This is the key of this server itself. It goes on the other one.");
  keep("source", { on: true, id: old.id || $security.randomString(20), url, key: k, every });
  round();
  return status(e);
}

/** POST /api/ecs/backup/run { allow: event id }: now. allow: take the copy that waits for an admin */
function run(e) {
  admin(e);
  const r = one($app, "backup_copies", "event_id = {:e} && state = 'hold'", { e: String((e.requestInfo().body || {}).allow || "") });
  if (r) { r.set("allowed", true); $app.save(r); }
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

module.exports = { events, event, file, done, tick, copyOf, refuse, guard, forget, forgetOlder, status, key, source, run, olderOne };
