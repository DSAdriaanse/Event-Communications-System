// How each station is in touch: over the internet, or by radio.

const iso = (t) => new Date(t).toISOString();
const GONE_MS = 150 * 1000;          // the same as in app/src/lib/stationLink.js
const PEOPLE = 30;
const json = (r, f) => { try { return JSON.parse(r.getString(f)) || {}; } catch (_) { return {}; } };

/**
 * POST /api/ecs/station-here { eventId, stationId, callsign, drops }: a device at this station is connected. Every minute while ECS is open there
 * (app/src/lib/presence.js). drops: how often it lost the connection in the last hour.
 */
function here(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || "");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const by = String(b.callsign || "").trim().toUpperCase().slice(0, 40), now = Date.now(), drops = Math.min(1000, Math.max(0, Math.floor(Number(b.drops)) || 0));
  let ok = false;
  $app.runInTransaction((tx) => {
    const station = tx.findRecordsByFilter("aide_stations", "id = {:s} && event_id = {:e}", "", 1, 0, { s: String(b.stationId || ""), e: eventId })[0];
    if (!station) return;                                         // deleted meanwhile, or of another event
    let r = tx.findRecordsByFilter("station_links", "station_id = {:s}", "", 1, 0, { s: station.id })[0];
    if (!r) { r = new Record(tx.findCollectionByNameOrId("station_links")); r.set("event_id", eventId); r.set("station_id", station.id); }
    const seen = Date.parse(r.getString("seen")) || 0, people = json(r, "people"), fresh = now - seen > GONE_MS;
    if (fresh || !r.getString("since")) r.set("since", iso(now));
    const mine = people[by] || {}, there = now - (Date.parse(mine.seen) || 0) <= GONE_MS;
    people[by] = { first: there && mine.first ? mine.first : iso(now), seen: iso(now) };
    const keep = Object.keys(people).sort((x, y) => (people[x].seen < people[y].seen ? 1 : -1)).slice(0, PEOPLE), kept = {};
    keep.forEach((k) => { kept[k] = people[k]; });
    // two devices at a station: the one that has it worse counts, for as long as it reports
    r.set("drops", !fresh && by !== r.getString("by") ? Math.max(drops, r.getInt("drops")) : drops);
    r.set("seen", iso(now)); r.set("by", by); r.set("people", kept);
    tx.save(r);
    ok = true;
  });
  return e.json(200, { ok });
}

/**
 * GET /api/ecs/station-links?eventId= -> { now, stations: { id: { seen, since, by, drops, people: [{ by, first, seen }], radio } } }
 * radio: the last time that net control wrote something down for this station, as a form, a message or a log entry. What came later than it
 * happened is from the station's own device.
 */
function list(e) {
  const eventId = String(e.request.url.query().get("eventId") || ""), stations = {};
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const rows = arrayOf(new DynamicModel({ id: "", form: "", log: "" }));
  $app.db().newQuery(`SELECT s.id AS id,
      COALESCE((SELECT MAX(f.at) FROM relay_forms f WHERE f.event_id = s.event_id AND f.station_name = s.name), '') AS form,
      COALESCE((SELECT MAX(m.created_date) FROM event_logs m WHERE m.event_id = s.event_id AND m.type = 'communication' AND m.from_station = s.name AND m.received_at = ''), '') AS log
    FROM aide_stations s WHERE s.event_id = {:e}`).bind({ e: eventId }).all(rows);
  rows.forEach((r) => {
    const heard = [r.form, r.log].map((x) => Date.parse(String(x).replace(" ", "T"))).filter((x) => !isNaN(x));
    stations[r.id] = { seen: "", since: "", by: "", drops: 0, people: [], radio: heard.length ? iso(Math.max.apply(null, heard)) : "" };
  });
  $app.findRecordsByFilter("station_links", "event_id = {:e}", "", 0, 0, { e: eventId }).forEach((l) => {
    const s = stations[l.getString("station_id")], people = json(l, "people");
    if (!s) return;
    ["seen", "since", "by"].forEach((k) => { s[k] = l.getString(k); });
    s.drops = l.getInt("drops");
    s.people = Object.keys(people).map((by) => ({ by, first: people[by].first, seen: people[by].seen })).sort((x, y) => (x.seen < y.seen ? 1 : -1));
  });
  return e.json(200, { now: iso(Date.now()), stations });
}
module.exports = { here, list };
