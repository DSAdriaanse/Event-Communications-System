// A whole event as a file, and back. The file has every record of the event as it is stored, also what no page shows (which phone sent
// a line, what was heard by radio), so that an event that moves to another server goes on as if nothing happened there.
// The browser puts the file together and takes it apart (app/src/lib/transfer.js). Everything that belongs to an event is found by its
// event_id, so a collection that is added later is in it without a change here.

const PAGE = 1000, OLD_MS = 24 * 3600 * 1000;
const NOT_FOR_FILES = ["report_key", "ai_key", "backup", "backup_primary"];          // two open the event without a sign-in: a new event gets its own. backup: whether this server lets it be copied
const VERSION = 2;

/** The collections of an event, in the order to put them back: what others point at comes first. */
function collections(app) {
  const events = app.findCollectionByNameOrId("events").id, all = [];
  app.findAllCollections("base").forEach((c) => {
    const refs = [];
    let ours = false;
    c.fields.forEach((f) => { if (f.type() !== "relation") return; if (f.name === "event_id" && f.collectionId === events) ours = true; else refs.push(f.collectionId); });
    if (ours) all.push({ id: c.id, name: c.name, refs });
  });
  all.sort((a, b) => (a.name < b.name ? -1 : 1));
  const out = [], done = {};
  while (all.length) {
    const i = Math.max(0, all.findIndex((c) => c.refs.every((r) => done[r] || r === c.id || !all.some((x) => x.id === r))));
    done[all[i].id] = true;
    out.push(all.splice(i, 1)[0].name);
  }
  return out;
}

/** A record as it is stored, with what is hidden. light: without what is in its files. */
function raw(rec, app, light) {
  const out = {};
  rec.collection().fields.forEach((f) => {
    const k = f.name, t = f.type();
    if (t === "number") out[k] = rec.getFloat(k);
    else if (t === "bool") out[k] = rec.getBool(k);
    else if (t === "json") { const v = rec.getString(k); out[k] = v ? JSON.parse(v) : null; }
    else if (t === "file") { const name = rec.getString(k); out[k] = name ? fileOf(app, rec.baseFilesPath(), name, light) : null; }
    else out[k] = rec.getString(k);
  });
  return out;
}
const fileOf = (app, folder, name, light) => ({ name: name.replace(/_[a-z0-9]{10}(\.[^.]*)?$/i, "$1"), base64: light ? null : contents(app, folder, name) });
function contents(app, folder, name) {
  const fs = app.newFilesystem();
  try { const r = fs.getReader(`${folder}/${name}`); try { return Buffer.from(toBytes(r, 60 * 1024 * 1024)).toString("base64"); } finally { r.close(); } } catch (err) { console.log("[ecs] export: file not found:", String(err)); return null; } finally { fs.close(); }
}

/**
 * GET /api/ecs/export?eventId=                             { format, version, event, collections, fields, lists }
 * GET /api/ecs/export?eventId=&collection=&after=<id>      { rows, next }: in the order of their ids, next "" when that was all
 */
function read(e) {
  const q = e.request.url.query(), eventId = String(q.get("eventId") || ""), col = String(q.get("collection") || "");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const names = collections($app);
  if (col) {
    if (names.indexOf(col) < 0) throw new BadRequestError("There is no such collection.");
    const recs = $app.findRecordsByFilter(col, "event_id = {:e} && id > {:a}", "id", PAGE, 0, { e: eventId, a: String(q.get("after") || "") });
    return e.json(200, { rows: recs.map((r) => raw(r, $app)), next: recs.length === PAGE ? recs[PAGE - 1].id : "" });
  }
  const event = raw($app.findRecordById("events", eventId), $app);
  NOT_FOR_FILES.forEach((k) => delete event[k]);
  const lists = {}, fields = { events: $app.findCollectionByNameOrId("events").fields.fieldNames().filter((k) => NOT_FOR_FILES.indexOf(k) < 0) };
  names.forEach((n) => { fields[n] = $app.findCollectionByNameOrId(n).fields.fieldNames(); });
  require(`${__hooks}/lib/lists.js`).all().forEach((l) => { lists[l.key] = l.items; });
  return e.json(200, { format: "ecs-event", version: VERSION, exported_at: new Date().toISOString(), event, collections: names, fields, lists });
}

// ------------------------------------------------------------------------------ and back

const adminOnly = (e) => { if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Only an admin can import an event."); };
const exists = (app, col, id) => { try { app.findRecordById(col, id); return true; } catch (_) { return false; } };

/** POST /api/ecs/import/start { eventId } -> { importId, taken }. taken: this server has that event already. */
function start(e) {
  adminOnly(e);
  const b = e.requestInfo().body || {};
  $app.db().newQuery("DELETE FROM import_parts WHERE at < {:t}").bind({ t: new Date(Date.now() - OLD_MS).toISOString() }).execute();
  return e.json(200, { importId: $security.randomString(20), taken: exists($app, "events", String(b.eventId || "")) });
}

/** POST /api/ecs/import/part { importId, n, data }: data is the JSON of [{ c: collection, r: record }]. */
function part(e) {
  adminOnly(e);
  const b = e.requestInfo().body || {}, rec = new Record($app.findCollectionByNameOrId("import_parts"));
  rec.set("import_id", String(b.importId || "")); rec.set("n", Number(b.n)); rec.set("data", String(b.data || "")); rec.set("at", new Date().toISOString());
  $app.save(rec);
  return e.json(200, { ok: true });
}

const wrong = (col, r, why) => new BadRequestError(`Nothing was imported. ${col} ${r.name || r.callsign || r.bib_number || r.label || r.item || r.subject || r.id || "without an id"}: ${why}`);

/** One record straight into the table: checked like any other, but without what ECS does when somebody enters something. */
function insert(tx, col, r) {
  const rec = new Record(col), files = [];
  col.fields.forEach((f) => {
    const k = f.name, v = r[k];
    if (v === undefined || v === null) return;
    if (f.type() === "file") { if (v.base64) files.push([k, v]); return; }
    // a link to something that was deleted, or that somebody took out of the file
    if (f.type() === "relation" && v && !f.required && !exists(tx, tx.findCollectionByNameOrId(f.collectionId).name, v)) return;
    rec.set(k, f.type() === "json" ? JSON.stringify(v) : v);
  });
  // the bib may have been changed in the file. "" marks a double from before there was one record for a bib
  if (col.name === "participants" && r.bib_key !== "") rec.set("bib_key", `${r.event_id}:${String(r.bib_number || "").trim().toUpperCase()}`);
  files.forEach(([k, v]) => rec.set(k, $filesystem.fileFromBytes(Buffer.from(v.base64, "base64"), v.name)));
  if (files.length) {                                               // the file has to be stored too
    // with a new id: the files of a record that made way are deleted by its id, after this. Nothing points at a document
    rec.set("id", $security.randomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789"));
    tx.save(rec);
    return;
  }
  try { tx.validate(rec); } catch (err) { throw wrong(col.name, r, String((err && err.message) || err)); }
  try { tx.db().insert(col.name, rec.dbExport(tx)).execute(); } catch (err) { throw wrong(col.name, r, /UNIQUE/i.test(String(err)) ? "it is in the file twice, or on this server already" : String(err)); }
}

/**
 * POST /api/ecs/import/finish { importId, parts, event, counts: { collection: n }, replace: event id or "", edited } -> { eventId, counts }
 * All of it or nothing. replace: everything in that event makes way for what is in the file. It keeps its id, PIN and links.
 * edited: somebody changed the file, so where each participant is has to be worked out again from their entries.
 */
function finish(e) {
  adminOnly(e);
  const b = e.requestInfo().body || {}, id = String(b.importId || ""), ev = b.event || {}, target = String(b.replace || ""), want = b.counts || {}, got = {};
  require(`${__hooks}/lib/backup.js`).refuse($app, target);
  $app.runInTransaction((tx) => {
    const names = collections(tx), cols = {}, events = tx.findCollectionByNameOrId("events");
    const nums = arrayOf(new DynamicModel({ n: 0 }));
    tx.db().newQuery("SELECT n FROM import_parts WHERE import_id = {:i} ORDER BY n").bind({ i: id }).all(nums);
    if (nums.length !== Number(b.parts) || nums.some((x, i) => x.n !== i)) throw new BadRequestError("Nothing was imported: not all of the file arrived. Try again.");
    allow(tx, b.lists || {});
    names.forEach((n) => { cols[n] = tx.findCollectionByNameOrId(n); });
    if (target) {
      const old = tx.findRecordById("events", target);
      if (tx.findRecordsByFilter("event_documents", "event_id = {:e} && file != ''", "", 0, 0, { e: target }).map((r) => tx.delete(r)).length) { /* with their files */ }
      names.forEach((n) => tx.db().newQuery(`DELETE FROM ${n} WHERE event_id = {:e}`).bind({ e: target }).execute());
      ["pin"].concat(NOT_FOR_FILES).forEach((k) => { ev[k] = old.getString(k); });
      tx.db().newQuery("DELETE FROM events WHERE id = {:e}").bind({ e: target }).execute();
      ev.id = target;
    } else {
      ev.report_key = $security.randomString(32);
      delete ev.ai_key; delete ev.backup; delete ev.backup_primary;
    }
    insert(tx, events, ev);
    for (let i = 0; i < nums.length; i++) {
      const p = tx.findRecordsByFilter("import_parts", "import_id = {:i} && n = {:n}", "", 1, 0, { i: id, n: i })[0];
      JSON.parse(p.getString("data")).forEach(({ c, r }) => {
        if (!cols[c]) throw new BadRequestError(`Nothing was imported: this ECS does not know "${c}". Update ECS here first.`);
        if (r.event_id !== ev.id) throw wrong(c, r, "it belongs to another event");
        insert(tx, cols[c], r);
        got[c] = (got[c] || 0) + 1;
      });
    }
    Object.keys(want).forEach((c) => { if ((got[c] || 0) !== want[c]) throw new BadRequestError(`Nothing was imported: ${got[c] || 0} of ${want[c]} records of ${c} arrived.`); });
    if (b.edited) require(`${__hooks}/lib/tracking.js`).recomputeEvent(tx, ev.id);
    tx.db().newQuery("DELETE FROM import_parts WHERE import_id = {:i}").bind({ i: id }).execute();
  });
  console.log(`[ecs] event ${ev.id} imported by ${e.auth.getString("label")}${target ? ", in place of what was there" : ""}`);
  return e.json(200, { eventId: ev.id, counts: got });
}

/** Names that the file uses from the lists (ECS Configuration) and that this server does not have. */
function allow(tx, lists) {
  const mine = require(`${__hooks}/lib/lists.js`);
  Object.keys(mine.LISTS).forEach((key) => { if (Array.isArray(lists[key]) && lists[key].length) mine.add(tx, key, lists[key].map(String)); });
}

const bytesOf = (base64) => Buffer.from(base64, "base64");
module.exports = { VERSION, collections, raw, fileOf, bytesOf, allow, read, start, part, finish };
