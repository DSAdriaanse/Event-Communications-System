// Links between ECS records, and what to do when the record they point at is gone.
//
// Only `event_id` is a real PocketBase relation (deleting an event deletes everything under it).
// The links below are plain text ids, which the database does not enforce. This module keeps them clean:
//
//   onDelete(app, record)   runs when a record is deleted, inside the same transaction:
//                           links that point at it are cleared, and rows that make no sense
//                           without it (a participant's status updates) are deleted with it.
//   find(app)               read-only report of dead links that exist now.
//   clean(app)              repairs them the same way onDelete would have.
//
// "clear" blanks the link and keeps the record (an assignment keeps its callsign and station name);
// "delete" removes the record (a status update without its participant is meaningless).

const LINKS = [
  { col: "aide_stations", field: "primary_frequency_id", parent: "frequencies", action: "clear" },
  { col: "aide_stations", field: "backup_frequency_id", parent: "frequencies", action: "clear" },
  { col: "assignments", field: "operator_id", parent: "operators", action: "clear" },
  { col: "assignments", field: "station_id", parent: "aide_stations", action: "clear" },
  { col: "participants", field: "current_location_station_id", parent: "aide_stations", action: "clear" },
  { col: "participant_status_updates", field: "participant_id", parent: "participants", action: "delete" },
  { col: "participant_status_updates", field: "aide_station_id", parent: "aide_stations", action: "clear" },
  { col: "bulletins", field: "event_log_id", parent: "event_logs", action: "clear" },
];

function apply(app, link, rec) {
  if (link.action === "delete") app.delete(rec);
  else { rec.set(link.field, ""); app.save(rec); }
}

/** The entries of a station that is deleted. All at once, and then each participant is worked out once, instead of again for every entry. */
function leaveStation(app, stationId) {
  const who = arrayOf(new DynamicModel({ id: "" }));
  app.db().newQuery("SELECT DISTINCT participant_id AS id FROM participant_status_updates WHERE aide_station_id = {:s}").bind({ s: stationId }).all(who);
  app.db().newQuery("UPDATE participant_status_updates SET aide_station_id = '', updated_date = {:t} WHERE aide_station_id = {:s}").bind({ s: stationId, t: new Date().toISOString().replace("T", " ") }).execute();
  const { recompute } = require(`${__hooks}/lib/tracking.js`);
  who.forEach((p) => recompute(app, p.id));
}

/** A record was deleted: fix everything that pointed at it. Never blocks the delete itself. */
function onDelete(app, record) {
  // Deleting an event removes the event first and then everything under it. Those children are going
  // anyway, and saving a record whose event is already gone would fail, so there is nothing to tidy.
  const eventId = record.getString("event_id");
  if (eventId) { try { app.findRecordById("events", eventId); } catch (_) { return; } }
  const parent = record.collection().name;
  for (const link of LINKS) {
    if (link.parent !== parent) continue;
    try {
      if (link.col === "participant_status_updates" && link.action === "clear") { leaveStation(app, record.id); continue; }
      const rows = app.findRecordsByFilter(link.col, `${link.field} = {:id}`, "", 0, 0, { id: record.id });
      for (const r of rows) apply(app, link, r);
    } catch (err) {
      // the nightly job picks up whatever this missed
      console.log(`[ecs] orphans: could not fix ${link.col}.${link.field} after deleting ${parent} ${record.id}:`, String(err));
    }
  }
}

function deadLinks(app) {
  const out = [];
  for (const link of LINKS) {
    const dead = arrayOf(new DynamicModel({ id: "" }));          // the names are from the list above, never from outside
    app.db().newQuery(`SELECT c.id AS id FROM ${link.col} c WHERE c.${link.field} != '' AND NOT EXISTS (SELECT 1 FROM ${link.parent} p WHERE p.id = c.${link.field})`).all(dead);
    if (dead.length) out.push({ link, rows: dead.map((d) => app.findRecordById(link.col, d.id)) });
  }
  return out;
}

/** Read-only. [{ collection, field, points_at, action, count, ids }] */
function find(app) {
  return deadLinks(app).map(({ link, rows }) => ({
    collection: link.col,
    field: link.field,
    points_at: link.parent,
    action: link.action,
    count: rows.length,
    ids: rows.slice(0, 20).map((r) => r.id),
  }));
}

/** Repairs what find() reports. Returns { cleared, deleted } with the number of records touched. */
function clean(app) {
  let cleared = 0, deleted = 0;
  const gone = new Set(); // a record deleted for one dead link may also be listed under another
  for (const { link, rows } of deadLinks(app)) {
    for (const r of rows) {
      if (gone.has(r.id)) continue;
      apply(app, link, r);
      if (link.action === "delete") { deleted++; gone.add(r.id); } else cleared++;
    }
  }
  return { cleared, deleted };
}

/** Route guard: superusers and ECS admins only. */
function guard(e) {
  if (e.hasSuperuserAuth() || (e.auth && e.auth.getString("role") === "admin")) return;
  throw new ForbiddenError("Admins only.");
}

module.exports = { onDelete, find, clean, guard };
