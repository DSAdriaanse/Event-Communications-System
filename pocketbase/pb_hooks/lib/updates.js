// Updates for a station without internet. The text is made in the browser (app/src/lib/update.js); the server counts them and keeps them.

/**
 * POST /api/ecs/station-update { eventId, stationId, base, state, lines: [{ n, text }], callsign } -> { number, at }
 * base: the number of the update this one starts from, 0 when it has everything.
 */
function create(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || ""), base = Number(b.base) || 0, lines = Array.isArray(b.lines) ? b.lines : [];
  require(`${__hooks}/lib/tracking.js`).access(e, eventId);
  let station = null;
  try { station = $app.findRecordById("aide_stations", String(b.stationId || "")); } catch (_) { /* said below */ }
  if (!station || station.getString("event_id") !== eventId) throw new BadRequestError("Choose a station of this event.");
  if (!lines.length) throw new BadRequestError("There is nothing in this update.");
  if (lines.length > 999) throw new BadRequestError("This update is too long. Leave out the positions of every participant.");
  if (!b.state || typeof b.state !== "object" || lines.some((l, i) => !l || l.n !== i + 1 || typeof l.text !== "string")) throw new BadRequestError("The update is not valid.");
  const by = String(b.callsign || "").trim().slice(0, 40) || e.auth.getString("label"), at = new Date().toISOString();
  let number = 1;
  $app.runInTransaction((tx) => {
    const last = tx.findRecordsByFilter("station_updates", "station_id = {:s}", "-number", 1, 0, { s: station.id })[0];
    number = last ? last.getInt("number") + 1 : 1;
    if (base && !tx.findRecordsByFilter("station_updates", "station_id = {:s} && number = {:n}", "", 1, 0, { s: station.id, n: base })[0]) throw new BadRequestError(`There is no update ${base} for this station.`);
    const r = new Record(tx.findCollectionByNameOrId("station_updates")), v = { event_id: eventId, station_id: station.id, number, base, at, by, lines, state: b.state };
    Object.keys(v).forEach((k) => r.set(k, v[k]));
    tx.save(r);
    require(`${__hooks}/lib/entries.js`).log(tx, eventId, e.auth.getString("label"), { from_callsign: by, to_station: station.getString("name"), content: `[Station update] Update ${number} for ${station.getString("name")} made${base ? `, changes since ${base}` : ", with everything"}.` });
  });
  return e.json(200, { number, at });
}
module.exports = { create };
