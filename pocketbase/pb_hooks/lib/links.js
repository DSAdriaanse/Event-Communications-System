// How each station is in touch: over the internet, or by radio.

const iso = (t) => new Date(t).toISOString();

/** POST /api/ecs/station-here { eventId, stationId, callsign }: a device at this station is connected. Every minute while ECS is open there (app/src/lib/presence.js). */
function here(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || "");
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  let station = null;
  try { station = $app.findRecordById("aide_stations", String(b.stationId || "")); } catch (_) { /* deleted meanwhile */ }
  if (!station || station.getString("event_id") !== eventId) return e.json(200, { ok: false });
  $app.db().newQuery(`INSERT INTO station_links (id, event_id, station_id, seen, by) VALUES ('l' || substr(lower(hex(randomblob(8))), 1, 14), {:e}, {:s}, {:t}, {:b})
    ON CONFLICT (station_id) DO UPDATE SET seen = excluded.seen, by = excluded.by`).bind({ e: eventId, s: station.id, t: iso(Date.now()), b: String(b.callsign || "").trim().toUpperCase().slice(0, 40) }).execute();
  return e.json(200, { ok: true });
}

/**
 * GET /api/ecs/station-links?eventId= -> { now, stations: { id: { seen, by, radio } } }
 * radio: the last time that net control wrote something down for this station, as a form, a message or a log entry. What came later than it
 * happened is from the station's own device.
 */
function list(e) {
  const eventId = String(e.request.url.query().get("eventId") || ""), stations = {};
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  const rows = arrayOf(new DynamicModel({ id: "", seen: "", by: "", form: "", log: "" }));
  $app.db().newQuery(`SELECT s.id AS id, COALESCE(l.seen, '') AS seen, COALESCE(l.by, '') AS by,
      COALESCE((SELECT MAX(f.at) FROM relay_forms f WHERE f.event_id = s.event_id AND f.station_name = s.name), '') AS form,
      COALESCE((SELECT MAX(m.created_date) FROM event_logs m WHERE m.event_id = s.event_id AND m.type = 'communication' AND m.from_station = s.name AND m.received_at = ''), '') AS log
    FROM aide_stations s LEFT JOIN station_links l ON l.station_id = s.id WHERE s.event_id = {:e}`).bind({ e: eventId }).all(rows);
  rows.forEach((r) => {
    const heard = [r.form, r.log].map((x) => Date.parse(String(x).replace(" ", "T"))).filter((x) => !isNaN(x));
    stations[r.id] = { seen: r.seen, by: r.by, radio: heard.length ? iso(Math.max.apply(null, heard)) : "" };
  });
  return e.json(200, { now: iso(Date.now()), stations });
}
module.exports = { here, list };
