// Races and their courses (see migration 1760000800).

const MAX_STOPS = 500;

/** POST /api/ecs/course { raceId, stops: [{ id?, station_id, mile, cutoff }] } : replaces a race's course, all or nothing. */
function saveCourse(e) {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Only an admin can change a course.");
  const body = e.requestInfo().body || {};
  let race;
  try { race = $app.findRecordById("races", String(body.raceId || "")); } catch (_) { throw new NotFoundError("Race not found."); }
  const eventId = race.getString("event_id");
  const stops = body.stops;
  if (!Array.isArray(stops)) throw new BadRequestError("stops must be a list.");
  if (stops.length > MAX_STOPS) throw new BadRequestError(`A course can have at most ${MAX_STOPS} stops.`);

  const stations = {};
  $app.findRecordsByFilter("aide_stations", "event_id = {:e}", "", 0, 0, { e: eventId }).forEach((s) => { stations[s.id] = true; });
  let last = 0;
  stops.forEach((s, i) => {
    const n = `Stop ${i + 1}: `;
    if (!s || !stations[s.station_id]) throw new BadRequestError(n + "choose a station of this event.");
    if (typeof s.mile !== "number" || !isFinite(s.mile) || s.mile < 0) throw new BadRequestError(n + "the mile must be a number, 0 or more.");
    if (s.mile < last) throw new BadRequestError(n + `mile ${s.mile} is before the previous stop (${last}).`);
    last = s.mile;
    if (s.cutoff && isNaN(Date.parse(s.cutoff))) throw new BadRequestError(n + "the cutoff is not a valid time.");
  });

  const out = [];
  $app.runInTransaction((tx) => {
    const old = {};
    tx.findRecordsByFilter("race_stops", "race_id = {:r}", "", 0, 0, { r: race.id }).forEach((r) => { old[r.id] = r; });
    const col = tx.findCollectionByNameOrId("race_stops");
    stops.forEach((s, i) => {
      // a stop that is still there keeps its id
      const rec = old[s.id] || new Record(col);
      if (old[s.id]) delete old[s.id];
      rec.set("event_id", eventId);
      rec.set("race_id", race.id);
      rec.set("station_id", s.station_id);
      rec.set("position", i + 1);
      rec.set("mile", s.mile);
      rec.set("cutoff", s.cutoff ? new Date(s.cutoff).toISOString() : "");
      if (!rec.getString("created_by")) rec.set("created_by", e.auth.getString("label"));
      tx.save(rec);
      out.push({ id: rec.id, station_id: s.station_id, position: i + 1, mile: s.mile, cutoff: rec.getString("cutoff") });
    });
    Object.keys(old).forEach((id) => tx.delete(old[id]));
    require(`${__hooks}/lib/tracking.js`).recomputeRace(tx, race.id);   // sightings may belong to other stops now
  });
  return e.json(200, { stops: out });
}

/** A participant can only be in a race of its own event. */
function checkParticipant(record) {
  const id = record.getString("race_id");
  if (!id) return;
  let race = null;
  try { race = $app.findRecordById("races", id); } catch (_) { /* reported below */ }
  if (!race || race.getString("event_id") !== record.getString("event_id")) throw new BadRequestError("That race is not part of this event.");
}

module.exports = { saveCourse, checkParticipant };
