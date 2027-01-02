// The Event Data Editor saves a whole table at once (app/src/lib/dataTable.js): all of it, or nothing.
const FIELDS = {
  operators: ["callsign", "full_name", "phone", "email", "license_class", "role", "status", "default_mode", "certifications", "position_source", "tracking_identifier", "latitude", "longitude", "notes"],
  assignments: ["operator_callsign", "station_name", "role", "start_time", "end_time", "status", "notes"],
  frequencies: ["name", "frequency_mhz", "repeater_offset", "tone", "mode", "use", "remarks", "notes"],
  aide_stations: ["station_id", "name", "type", "status", "primary_frequency_id", "backup_frequency_id", "start_datetime", "end_datetime", "assets", "position_source", "waypoint_name", "tracking_identifier", "latitude", "longitude", "notes"],
};
// assignments hold these by name
const NAMED = { operators: ["callsign", "operator_callsign", "operator_id"], aide_stations: ["name", "station_name", "station_id"] };
// ECS changes these by itself (APRS, a waypoint that moved), so that is not somebody else's work
const MOVES = ["latitude", "longitude"];
const MOST = 1000;

/**
 * POST /api/ecs/data-table { eventId, table, rows: [{ key, id, set, was }], gone: [{ key, id, was }] } -> { added, changed, deleted, renamed }
 * or 409 { conflicts: [{ key, field }] } when somebody saved something else in one of these cells since they were loaded. renamed: assignments that follow a new name
 */
function save(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || ""), table = String(b.table || ""), fields = FIELDS[table];
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const rows = Array.isArray(b.rows) ? b.rows : [], gone = Array.isArray(b.gone) ? b.gone : [];
  if (!fields) throw new BadRequestError("There is no such table.");
  if (!rows.length && !gone.length) throw new BadRequestError("There is nothing to save.");
  if (rows.length + gone.length > MOST) throw new BadRequestError(`At most ${MOST} rows at once.`);
  const label = e.auth ? e.auth.getString("label") : "", out = { added: 0, changed: 0, deleted: 0, renamed: 0 }, conflicts = [];
  // as the browser got it: JSON, with "" for nothing
  const plain = (v) => { const x = v === undefined || v === null ? "" : v; return JSON.stringify(Array.isArray(x) && !x.length ? "" : x); };
  const nowOf = (rec, f) => { const v = JSON.parse(JSON.stringify(rec)); return v[f]; };
  const find = (tx, id) => { try { const r = tx.findRecordById(table, id); return r.getString("event_id") === eventId ? r : null; } catch (_) { return null; } };
  try {
    $app.runInTransaction((tx) => {
      gone.forEach((g) => {
        const rec = find(tx, String(g.id || ""));
        if (!rec) return;                                     // deleted already
        const differ = fields.filter((f) => MOVES.indexOf(f) < 0 && plain(nowOf(rec, f)) !== plain((g.was || {})[f]));
        if (differ.length) { differ.forEach((f) => conflicts.push({ key: g.key, field: f })); return; }
        tx.delete(rec); out.deleted++;
      });
      const renames = [];
      let last = -1;
      if (["frequencies", "aide_stations"].indexOf(table) >= 0) tx.findRecordsByFilter(table, "event_id = {:e}", "-sort_order", 1, 0, { e: eventId }).forEach((r) => { last = r.getInt("sort_order"); });
      const fill = (rec, set) => Object.keys(set).forEach((f) => { if (fields.indexOf(f) < 0) throw new BadRequestError(`There is no column ${f}.`); rec.set(f, set[f]); });
      const keep = (rec, r) => {
        try { tx.save(rec); }
        catch (err) { const set = r.set || {}; throw new BadRequestError(`${rec.getString("callsign") || rec.getString("name") || rec.getString("operator_callsign") || "A new row"} could not be saved: ${String(err.message || err).replace(/^.*?Error: /, "")}${Object.keys(set).length ? "" : " (nothing in it)"}`); }
      };
      rows.forEach((r) => {
        const set = r.set || {}, was = r.was || {};
        if (!r.id) {
          // it has its id from the browser: sent again after the answer was lost, it is there already
          if (!/^[a-z0-9]{15}$/.test(String(r.key || ""))) throw new BadRequestError("A new row has no id.");
          if (find(tx, r.key)) return;
          const rec = new Record(tx.findCollectionByNameOrId(table));
          rec.set("id", r.key); rec.set("event_id", eventId); rec.set("created_by", label);
          fill(rec, set);
          if (last >= -1 && ["frequencies", "aide_stations"].indexOf(table) >= 0) rec.set("sort_order", ++last);
          keep(rec, r); out.added++;
          return;
        }
        const rec = find(tx, String(r.id));
        if (!rec) { conflicts.push({ key: r.key, field: "" }); return; }
        const differ = Object.keys(was).filter((f) => MOVES.indexOf(f) < 0 && plain(nowOf(rec, f)) !== plain(was[f]) && plain(nowOf(rec, f)) !== plain(set[f]));
        if (differ.length) { differ.forEach((f) => conflicts.push({ key: r.key, field: f })); return; }
        const n = NAMED[table], old = n ? rec.getString(n[0]) : "";
        fill(rec, set);
        keep(rec, r); out.changed++;
        if (n && old && rec.getString(n[0]) !== old) renames.push([old, rec.getString(n[0]), rec.id]);
      });
      if (conflicts.length) throw new Error("conflicts");
      out.renamed = follow(tx, table, eventId, renames);
    });
  } catch (err) { if (conflicts.length) return e.json(409, { message: "Somebody else changed some of this meanwhile.", conflicts }); throw err; }
  return e.json(200, out);
}

/** What else says a callsign or the name of a position in words goes along when it changes: assignments, and for a position its open
 *  resource requests, for a callsign the event's net control. The log keeps what was said. renames: [[old, new, id]], all at once, so that two names can be swapped. Returns how many assignments. */
function follow(tx, table, eventId, renames) {
  if (!NAMED[table] || !renames.length) return 0;
  const [name, field, link] = NAMED[table], low = (x) => String(x).trim().toLowerCase(), left = {};
  let n = 0;
  tx.findRecordsByFilter(table, "event_id = {:e}", "", 0, 0, { e: eventId }).forEach((x) => { if (!renames.some((r) => r[2] === x.id)) left[low(x.getString(name))] = true; });
  tx.findRecordsByFilter("assignments", "event_id = {:e}", "", 0, 0, { e: eventId }).forEach((a) => {
    const id = a.getString(link), hit = renames.find((r) => (id ? id === r[2] : true) && low(a.getString(field)) === low(r[0]));
    // another one still has the old name, and this was perhaps about that one
    if (!hit || (!id && left[low(hit[0])])) return;
    a.set(field, hit[1]); tx.save(a); n++;
  });
  // these have no link to go by, so only a name that nobody else still has
  const renamedTo = (said) => renames.find((r) => low(r[0]) === low(said) && !left[low(r[0])]);
  if (table === "aide_stations") tx.findRecordsByFilter("resource_requests", "event_id = {:e}", "", 0, 0, { e: eventId }).forEach((q) => {
    const hit = renamedTo(q.getString("station_name"));
    if (hit && ["Fulfilled", "Cancelled"].indexOf(q.getString("status")) < 0) { q.set("station_name", hit[1]); tx.save(q); }
  });
  if (table === "operators") {
    const event = tx.findRecordById("events", eventId), hit = renamedTo(event.getString("net_control_callsign"));
    if (hit) { event.set("net_control_callsign", hit[1]); tx.save(event); }
  }
  return n;
}

/** The same when it is changed on its own page: both are saved, or neither. */
function renamed(e) {
  const table = e.record.collection().name, name = NAMED[table][0], old = e.record.original().getString(name), now = e.record.getString(name);
  if (!old || !now || old === now) return e.next();
  const app = e.app;
  try { app.runInTransaction((tx) => { e.app = tx; follow(tx, table, e.record.getString("event_id"), [[old, now, e.record.id]]); e.next(); }); }
  finally { e.app = app; }
}

module.exports = { save, renamed, FIELDS };
