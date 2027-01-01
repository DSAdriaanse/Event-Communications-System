// Participant tracking: from sightings ("bib 42 was at Freeman at 14:10") to where each participant is on their course.
//
// Sightings are the only thing people enter. Everything else (visit, location, status) is worked out from all
// of a participant's sightings in time order, every time one is added, changed or deleted. So a sighting that
// arrives late, or is corrected, lands in the right place and never overrides a newer one.

const HOUR = 3600 * 1000;
const PLACES = ["Seen", "In", "Out", "DNF", "Completed", "Withdrawn"];   // these say where a participant is
const ENDS = ["DNS", "DNF", "Completed", "Withdrawn"];                   // these change the participant's status
const LEAVES = ["Out", "DNF", "Withdrawn"];
const TYPES = ["Seen", "In", "Out", "DNS", "DNF", "Completed", "Comment", "Withdrawn"];
const PINNED = ["Needs help", "Search started"];    // these stay until somebody closes them
const iso = (ms) => (ms ? new Date(ms).toISOString() : "");
const EARLY_MS = 10 * 60 * 1000;   // the same rule as on Station Data Entry (app/src/lib/bulk.js)
const HEARD_MS = 30 * 60 * 1000;   // the same entry, heard on the radio and sent by the phone
const TIMES_DIFFER_MS = 5 * 60 * 1000;   // from here on a person decides which of the two times is right
const FASTEST_MPH = 12;            // for a race without an expected pace
const FASTEST_TIMES_BASELINE = 2.5;

/**
 * Match sightings to the stops of a course. Pure: no database.
 *   stops      [{ id, station, mile }] in course order. A station passed twice has two stops.
 *   sightings  [{ type, station, t (ms), stopId, fixed }] in time order
 *   opt        { start (ms or null), fastMph }
 * Returns { at: index of the furthest stop reached or -1, visits: [{ stop: index or -1, flag, guess }] }. guess: the stop it
 * would be if a person says that a flagged entry is right after all, or -1.
 *
 * A second sighting at the same station is the same visit unless there was time to go round to the next one.
 * Flags: off_course (not a station of this race), too_soon (faster than anybody can go: a wrong bib or a wrong
 * time), backwards (only passed before). A flagged sighting does not move the participant along the course.
 */
function matchVisits(stops, sightings, opt) {
  const fast = opt.fastMph || FASTEST_MPH;
  const needs = (from, to) => Math.max(0, stops[to].mile - (from >= 0 ? stops[from].mile : 0)) / fast * HOUR;
  let cur = -1, at = -1, last = null, lastType = "";
  if (opt.start) {
    last = opt.start; lastType = "Out";                       // everybody left the start at the start time
    if (stops.length && stops[0].mile === 0) cur = 0;
  }
  const visits = sightings.map((s) => {
    if (!stops.length) return { stop: -1, flag: "" };
    let i = -1, flag = "", guess = -1;
    const fixed = s.fixed ? stops.findIndex((x) => x.id === s.stopId) : -1;
    if (fixed >= 0) i = fixed;
    else if (s.type === "Completed") i = stops.length - 1;
    else if (!s.station) return { stop: -1, flag: "" };
    else {
      const next = stops.findIndex((x, k) => k > cur && x.station === s.station);
      const lapse = last === null ? Infinity : s.t - last;
      if (cur >= 0 && stops[cur].station === s.station) {
        const leaving = LEAVES.indexOf(s.type) >= 0 && lastType !== "Out";
        i = next >= 0 && !leaving && lapse >= needs(cur, next) ? next : cur;
      } else if (next >= 0) {
        if (lapse < needs(cur, next)) { flag = "too_soon"; guess = next; } else i = next;
      } else {
        stops.forEach((x, k) => { if (x.station === s.station) guess = k; });
        flag = guess >= 0 ? "backwards" : "off_course";
      }
    }
    if (i >= 0) { cur = i; at = i; last = s.t; lastType = s.type; }
    return { stop: i, flag, guess };
  });
  return { at, visits };
}

/**
 * Pace and clock from matched sightings. Pure: no database.
 *   seen   [{ stop: index, t, type }] in time order, only the ones that were matched
 *   opt    { start (ms or null), inOut, fastMph }
 * Returns { pace (mph, 0 if unknown), paceFrom, paceTo (miles), clockStart, clockMile, inSince, arrived } (times in ms or null).
 * arrived: [{ stop, t }], when they first got to each stop. A leg faster than fastMph was accepted by hand (a ride, a wrong
 * start time) and says nothing about how fast somebody runs, so it is left out of the pace.
 * Pace is that of the last leg: miles / time from leaving one station to arriving at the next. A station where nobody logged them
 * joins the legs on both sides into one, with the time spent there in it. With "seen" only there is one time per station, so
 * the time spent there counts as travel.
 */
function progress(stops, seen, opt) {
  const visits = [];
  seen.forEach((s) => {
    const v = visits[visits.length - 1];
    if (v && v.stop === s.stop) { v.last = s.t; v.type = s.type; if (s.type !== "In") v.in = null; else if (v.in === null) v.in = s.t; }
    else visits.push({ stop: s.stop, first: s.t, last: s.t, type: s.type, in: s.type === "In" ? s.t : null });
  });
  let leg = { pace: 0, from: 0, to: 0 }, from = opt.start ? { mile: 0, t: opt.start } : null;
  visits.forEach((v) => {
    const mile = stops[v.stop].mile;
    const h = from ? (v.first - from.t) / HOUR : 0;
    if (h > 0 && mile > from.mile && (!opt.fastMph || (mile - from.mile) / h <= opt.fastMph)) leg = { pace: Math.round((mile - from.mile) / h * 1000) / 1000, from: from.mile, to: mile };
    from = { mile, t: opt.start && mile === 0 ? Math.max(v.last, opt.start) : v.last };     // tapped at the start line before the start
  });
  const v = visits[visits.length - 1];
  const inside = !!v && opt.inOut && v.type === "In";
  return {
    pace: leg.pace, paceFrom: leg.from, paceTo: leg.to,
    clockStart: v && !inside ? from.t : null, clockMile: v ? from.mile : 0, inSince: inside ? v.in : null,
    arrived: visits.map((x) => ({ stop: x.stop, t: x.first })),
  };
}

const when = (r) => { const t = Date.parse(r.getString("timestamp")); return isNaN(t) ? Date.parse(r.getString("created_date")) || 0 : t; };

function put(rec, values) {
  let changed = false;
  Object.keys(values).forEach((k) => { if (rec.getString(k) !== values[k]) { rec.set(k, values[k]); changed = true; } });
  return changed;
}

function findOrNull(app, col, id) {
  if (!id) return null;
  try { return app.findRecordById(col, id); } catch (_) { return null; }
}

/** All entries of a bib in time order, matched to its course. without: ids of entries to leave out. */
function matched(app, p, without) {
  const all = app.findRecordsByFilter("participant_status_updates", "participant_id = {:p}", "", 0, 0, { p: p.id })
    .filter((r) => !without || without.indexOf(r.id) < 0)
    .map((r) => ({ r, t: when(r), type: r.getString("update_type"), station: r.getString("aide_station_id"), name: r.getString("aide_station_name"), stopId: r.getString("stop_id"), fixed: r.getBool("stop_fixed") }))
    .sort((a, b) => a.t - b.t || (a.r.getString("created_date") < b.r.getString("created_date") ? -1 : 1));
  const race = findOrNull(app, "races", p.getString("race_id"));
  const start = race ? Date.parse(race.getString("start_time")) || null : null;
  const stops = (race ? app.findRecordsByFilter("race_stops", "race_id = {:r}", "position", 0, 0, { r: race.id }) : [])
    .map((s) => ({ id: s.id, station: s.getString("station_id"), mile: s.getFloat("mile"), cutoff: Date.parse(s.getString("cutoff")) || null }));
  const mph = (f) => (race ? race.getFloat(f) : 0);
  const fastMph = mph("fast_mph") || mph("baseline_mph") * FASTEST_TIMES_BASELINE || FASTEST_MPH;
  const places = all.filter((s) => PLACES.indexOf(s.type) >= 0);
  return { all, places, stops, start, fastMph, m: matchVisits(stops, places, { start, fastMph }) };
}

/** Work out a participant's visits, location and status again. removedType: the type of a sighting that was just deleted or changed. */
function recompute(app, participantId, removedType) {
  const p = findOrNull(app, "participants", participantId);
  const event = p && findOrNull(app, "events", p.getString("event_id"));
  if (!event) return null;
  const x = matched(app, p), { places, stops, m } = x;
  places.forEach((s, i) => {
    const v = m.visits[i];
    if (put(s.r, { stop_id: v.stop >= 0 ? stops[v.stop].id : "", flag: v.flag })) app.save(s.r);
  });
  const values = { ...stateOf(event, x), leap: String(leapOf(x).count) };
  // Dropped and finished stay so until that entry is corrected. A status set by hand has no entry and is left alone.
  if (!values.status && removedType && p.getString("status") === removedType) values.status = "Active";
  if (!values.status) delete values.status;
  if (put(p, values)) app.save(p);
  return p;
}

/** Where a participant is, and their clock and pace, from the entries of matched(). status: "" when no entry says so. */
function stateOf(event, { all, places, stops, start, fastMph, m }) {
  const g = progress(stops, places.map((s, i) => ({ stop: m.visits[i].stop, t: s.t, type: s.type })).filter((s) => s.stop >= 0), { start, fastMph, inOut: event.getString("tracking") === "InOut" });

  // Checks. One counts until the participant is seen again, except that help and searches stay until somebody closes them.
  const checks = all.filter((s) => s.type === "Check").map((s) => ({ t: s.t, r: s.r, status: s.r.getString("check_status"), mile: s.r.getFloat("mile") }));
  const lastSeen = places.length ? places[places.length - 1].t : -Infinity;
  let check = null;
  checks.forEach((c) => {
    if (c.status === "Resolved") check = null;
    else if (PINNED.indexOf(c.status) >= 0) check = c;
    else if (c.t >= lastSeen && !(check && PINNED.indexOf(check.status) >= 0)) check = c;
  });
  // "seen near mile 80 at 14:10" restarts the clock from there
  const spot = checks.filter((c) => c.mile > 0 && c.t >= lastSeen).pop();
  if (spot) { g.clockStart = spot.t; g.clockMile = spot.mile; g.inSince = null; }

  const located = places.filter((s) => s.station || s.name);
  const here = located[located.length - 1];
  const odd = places.length && m.visits[places.length - 1].flag ? places[places.length - 1] : null;
  const timed = all.filter((s) => s.type !== "Comment" && s.type !== "Check");
  const ends = all.filter((s) => ENDS.indexOf(s.type) >= 0);
  return {
    current_location_station_id: here ? here.station : "",
    current_location_name: here ? here.name : "",
    current_stop_id: m.at >= 0 ? stops[m.at].id : "",
    last_sighting_type: places.length ? places[places.length - 1].type : "",
    odd_id: odd ? odd.r.id : "", odd_flag: odd ? m.visits[places.length - 1].flag : "",
    missed_gates: g.arrived.filter((a) => stops[a.stop].cutoff && a.t > stops[a.stop].cutoff).map((a) => stops[a.stop].id).join(","),
    pace_mph: String(g.pace), pace_from: String(g.paceFrom), pace_to: String(g.paceTo), clock_mile: String(g.clockMile), clock_start: iso(g.clockStart), in_since: iso(g.inSince),
    check_status: check ? check.status : "", check_until: check ? check.r.getString("check_until") : "", check_at: check ? iso(check.t) : "",
    check_by: check ? check.r.getString("recorded_by") : "", check_comment: check ? check.r.getString("comment") : "",
    last_update_date: timed.length ? new Date(timed[timed.length - 1].t).toISOString() : "",
    status: ends.length ? ends[ends.length - 1].type : "",
  };
}

/** The last step along the course: { count: stops without an entry in it, from, to (indexes), t0, t1 (ms), entries: those at the last stop }. */
function leapOf({ places, stops, start, m }) {
  const to = m.at, entries = places.filter((s, i) => m.visits[i].stop === to);
  if (to < 1 || !entries.length || entries.some((s) => s.fixed)) return { count: 0 };
  let from = start && stops[0].mile === 0 ? 0 : -1, t0 = start;
  places.forEach((s, i) => { const k = m.visits[i].stop; if (k >= 0 && k < to) { from = k; t0 = s.t; } });
  return { count: t0 === null ? 0 : to - from - 1, from, to, t0, t1: entries[0].t, entries };
}

const SKIP_STOPS = 2, AROUND_MS = 3 * HOUR, SEEN_THERE = 2;
/**
 * Seen further on, but not at two or more stations in between that did log others at the time: probably somebody else's bib. An entry like
 * that must not take an overdue participant off the list. null, or how the participant stands without it: the fields of stateOf() and
 *   odd_id, odd_flag "skipped", odd: { type, place, at }, missed: names of those stations
 * A station that logged nobody around that time does not count, so stations without a connection do not put everybody here.
 */
function skipped(app, p) {
  if (p.getInt("leap") < SKIP_STOPS) return null;
  const event = findOrNull(app, "events", p.getString("event_id")), x = matched(app, p), leap = leapOf(x);
  if (!event || leap.count < SKIP_STOPS) return null;
  const a = x.stops[leap.from] || { mile: 0, station: "" }, b = x.stops[leap.to], missed = [];
  x.stops.slice(leap.from + 1, leap.to).forEach((s) => {
    if (!s.station || s.station === a.station || s.station === b.station || missed.indexOf(s.station) >= 0) return;
    const pass = leap.t0 + (b.mile > a.mile ? (s.mile - a.mile) / (b.mile - a.mile) : 0) * (leap.t1 - leap.t0), n = new DynamicModel({ n: 0 });
    app.db().newQuery("SELECT COUNT(DISTINCT participant_id) AS n FROM participant_status_updates WHERE event_id = {:e} AND aide_station_id = {:s} AND timestamp >= {:a} AND timestamp <= {:b} AND participant_id != {:p}")
      .bind({ e: event.id, s: s.station, a: iso(pass - AROUND_MS), b: iso(pass + AROUND_MS), p: p.id }).one(n);
    if (n.n >= SEEN_THERE) missed.push(s.station);
  });
  if (missed.length < SKIP_STOPS) return null;
  const out = leap.entries.map((s) => s.r.id), first = leap.entries[0], rest = matched(app, p, out), state = stateOf(event, rest);
  const ended = x.all.some((s) => ENDS.indexOf(s.type) >= 0);
  return {
    ...state, status: state.status || (ended ? "Active" : p.getString("status")), odd_id: first.r.id, odd_flag: "skipped",
    odd: { type: first.type, place: first.name, at: iso(first.t) }, missed: missed.map((id) => { const s = findOrNull(app, "aide_stations", id); return s ? s.getString("name") : ""; }).filter(Boolean),
  };
}

/** Everybody in the event for whom that is so: [{ id, ...skipped() }], with numbers as numbers. */
function allSkipped(app, eventId) {
  const NUMBERS = ["pace_mph", "pace_from", "pace_to", "clock_mile"];
  return app.findRecordsByFilter("participants", "event_id = {:e} && leap >= {:n}", "bib_number", 300, 0, { e: eventId, n: SKIP_STOPS }).map((p) => {
    const s = skipped(app, p);
    if (!s) return null;
    NUMBERS.forEach((k) => { s[k] = Number(s[k]) || 0; });
    return { id: p.id, ...s };
  }).filter(Boolean);
}

/** Everybody in an event: it switched between "seen" and in and out. */
function recomputeEvent(app, eventId) {
  app.findRecordsByFilter("participants", "event_id = {:e}", "", 0, 0, { e: eventId }).forEach((p) => recompute(app, p.id));
}

/** Everybody in a race: its course, start or pace changed. */
function recomputeRace(app, raceId) {
  app.findRecordsByFilter("participants", "race_id = {:r}", "", 0, 0, { r: raceId }).forEach((p) => recompute(app, p.id));
}

// ---- record hooks (main.pb.js)

const bibKey = (eventId, bib) => `${eventId}:${String(bib).trim().toUpperCase()}`;

/** One record per bib in an event. */
function checkBib(app, record) {
  const bib = record.getString("bib_number").trim();
  record.set("bib_number", bib);
  const key = bibKey(record.getString("event_id"), bib);
  if (record.getString("bib_key") === key) return;
  const old = record.isNew() ? null : record.original();
  const others = app.findRecordsByFilter("participants", "bib_key = {:k} && id != {:id}", "", 1, 0, { k: key, id: record.id || "" });
  if (others.length) {
    // a double from before this rule can still be edited; it is merged from the Bib Entry
    if (old && bibKey(old.getString("event_id"), old.getString("bib_number")) === key) { record.set("bib_key", ""); return; }
    throw new BadRequestError(`Bib ${bib} is already in this event.`);
  }
  record.set("bib_key", key);
}

/** A sighting was saved. before: the record as it was, or null for a new one. */
function sightingSaved(app, record, before) {
  const watched = ["update_type", "participant_id", "aide_station_id", "aide_station_name", "timestamp", "stop_fixed", "check_status", "check_until", "mile", "comment"];
  if (before) {
    const same = (f) => before.getString(f) === record.getString(f);
    if (watched.every(same) && (same("stop_id") || !record.getBool("stop_fixed"))) return;
    if (!same("participant_id")) recompute(app, before.getString("participant_id"), before.getString("update_type"));
  }
  recompute(app, record.getString("participant_id"), before ? before.getString("update_type") : "");
}

// ---- routes

function access(e, eventId) {
  if (!e.auth) throw new UnauthorizedError("Sign in first.");
  if (e.auth.getString("role") !== "admin" && e.auth.getString("event_id") !== eventId) throw new ForbiddenError("That is not your event.");
}

function describe(app, p, u) {
  const stop = findOrNull(app, "race_stops", u.getString("stop_id"));
  let visit = null;
  if (stop) {
    const same = app.findRecordsByFilter("race_stops", "race_id = {:r} && station_id = {:s}", "position", 0, 0, { r: stop.getString("race_id"), s: stop.getString("station_id") });
    visit = { number: same.findIndex((s) => s.id === stop.id) + 1, of: same.length, mile: stop.getFloat("mile") };
  }
  return { id: u.id, participant_id: p.id, bib: p.getString("bib_number"), name: p.getString("runner_name"), status: p.getString("status"), type: u.getString("update_type"), timestamp: u.getString("timestamp"), flag: u.getString("flag"), visit };
}

/**
 * POST /api/ecs/sighting { eventId, bib, type, stationId?, at?, comment?, callsign?, clientId?, held?, sheet?, last? }
 * One call for "bib 42 is in": adds the bib if it is new, records the sighting, works out the rest.
 * The same clientId sent again returns the first result.
 */
function sighting(e) {
  const b = e.requestInfo().body || {};
  const text = (k, max) => String(b[k] === undefined || b[k] === null ? "" : b[k]).trim().slice(0, max);
  const eventId = text("eventId", 40), stationId = text("stationId", 40), now = Date.now(), label = e.auth ? e.auth.getString("label") : "";
  access(e, eventId);
  if (!findOrNull($app, "events", eventId)) throw new NotFoundError("Event not found.");
  const at = b.at ? Date.parse(b.at) : now;
  if (isNaN(at)) throw new BadRequestError("The time is not valid.");
  if (at > now + 5 * 60 * 1000) throw new BadRequestError("The time is in the future. Check the clock on this device.");
  const station = findOrNull($app, "aide_stations", stationId);
  if (stationId && (!station || station.getString("event_id") !== eventId)) throw new BadRequestError("Choose a station of this event.");
  let out;
  const sheet = text("sheet", 20).toUpperCase();
  $app.runInTransaction((tx) => {
    out = record(tx, { eventId, bib: text("bib", 100), type: text("type", 20), station, at, now, comment: text("comment", 2000), by: text("callsign", 40) || label, label, clientId: text("clientId", 64), form: "", sheet, last: !!b.last, held: Number(b.held) || 0 }, e);
    if (b.last) require(`${__hooks}/lib/review.js`).leftOver(tx, eventId, sheet);
    const who = out.participant_id && !out.flag && findOrNull(tx, "participants", out.participant_id), odd = who ? skipped(tx, who) : null;
    if (odd && odd.odd_id === out.id) { out.flag = "skipped"; out.missed = odd.missed; }
  });
  return e.json(200, out);
}

/** The record of a bib, added if it is new. */
function bibOf(tx, eventId, bib, label) {
  let p = tx.findRecordsByFilter("participants", "bib_key = {:k}", "", 1, 0, { k: bibKey(eventId, bib) })[0];
  if (p) return p;
  p = new Record(tx.findCollectionByNameOrId("participants"));
  p.set("event_id", eventId); p.set("bib_number", bib); p.set("runner_name", "Unknown"); p.set("created_by", label);
  const races = tx.findRecordsByFilter("races", "event_id = {:e}", "", 2, 0, { e: eventId });
  if (races.length === 1) p.set("race_id", races[0].id);
  tx.save(p);
  return p;
}

/**
 * Record one sighting. c: { eventId, bib, type, station (record or null), at, now, comment, by, label, clientId, form: confirmation code
 * when it came by radio, sheet: code of the phone's sheet, last: nothing else of that sheet is waiting, held: how long it waited on the
 * device (ms; a time typed in later by hand is not that), anyway: not a copy, decided: a person said on Review that it belongs here }.
 * A copy of what is here already is joined with it. One that net control corrected or deleted waits on Review (lib/review.js).
 */
function record(tx, c, e) {
  const { eventId, type, at, clientId, label, form } = c, bib = String(c.bib || "").trim().slice(0, 100), comment = String(c.comment || "").trim().slice(0, 2000);
  if (!bib) throw new BadRequestError("Enter a bib number.");
  if (TYPES.indexOf(type) < 0) throw new BadRequestError("Unknown entry type.");
  const entries = require(`${__hooks}/lib/entries.js`);
  // logged without a station, and then sent or read out for one: it belongs there, and is the same entry that net control has
  const station = c.station || (!form && c.sheet ? entries.stationOfSheet(tx, eventId, c.sheet) : null);
  if ((type === "In" || type === "Out") && !station) throw new BadRequestError("Choose a station for in and out times.");
  const review = require(`${__hooks}/lib/review.js`);
  const place = station ? station.getString("name") : "", stationId = station ? station.id : "", sheet = c.sheet || "", waited = c.held > entries.LATE_MS || (!!sheet && !form);      // on a sheet: net control may have it already, however short it waited
  const same = c.decided ? null : review.seen(tx, eventId, clientId);
  if (same) {
    const u = findOrNull(tx, "participant_status_updates", same.getString("record_id")), who = u && findOrNull(tx, "participants", u.getString("participant_id"));
    return who ? { ...describe(tx, who, u), repeated: true } : { bib, name: "", type, timestamp: iso(at), flag: "", visit: null, repeated: true };
  }
  // typed in afterwards with its time, by net control or from a paper list
  const hand = c.hand !== undefined ? !!c.hand : !form && !waited && !c.decided && c.now - at > entries.LATE_MS;
  const data = { bib, type, station: stationId, station_name: place, at: iso(at), comment, by: c.by, ...(c.anyway ? { anyway: true } : {}), ...(hand ? { hand: true } : {}) };
  const line = { kind: "bib", client_id: clientId, via: form ? "radio" : waited ? "phone" : "", sheet, form, key: review.bibKey(type, stationId, bib), at, data, last: !!c.last };
  const count = (what) => { if (!form && !c.decided && !c.quiet) entries.catchUp(tx, eventId, place, "bibs", at, label, c.held, what); };
  const hold = (reason, first, rec) => {
    const other = rec ? rec.id : "", mine = rec ? review.bibNow(tx, rec) : null;
    const kept = review.arrived(tx, eventId, { ...line, record_id: other, joined: first ? first.getString("client_id") : "copy" });
    review.hold(tx, eventId, { kind: "bib", reason, line: first, recordId: other, mine, theirs: data, sheet, form: form || (first ? first.getString("form") : ""), arrivalId: kept ? kept.id : "" });
    review.join(tx, first, clientId);
    count("review");
    return { bib, name: "", type, timestamp: iso(at), flag: "", visit: null, review: true };
  };
  let p = tx.findRecordsByFilter("participants", "bib_key = {:k}", "", 1, 0, { k: bibKey(eventId, bib) })[0];
  const isNew = !p, near = (x) => Math.abs(when(x) - at);
  const here = (filter, max) => (isNew ? [] : tx.findRecordsByFilter("participant_status_updates", `participant_id = {:p} && update_type = {:t} && aide_station_id = {:s} && ${filter}`, "", 0, 0, { p: p.id, t: type, s: stationId, f: form })
    .filter((r) => near(r) <= max).sort((x, y) => near(x) - near(y)));

  // the phone got its connection back while net control was still typing the form: it is here already
  // from the same sheet it is the same one, also when the time was heard wrong
  let early = null;
  if (form && sheet && !c.anyway && !c.decided) early = here("form_code = ''", HEARD_MS).filter((r) => { const own = review.lineOf(tx, r.id, "phone").line; return !!own && own.getString("sheet") === sheet; })[0] || null;
  if (!early && form && !c.anyway && !c.decided) early = here("form_code != {:f}", EARLY_MS)[0] || null;
  if (!early && form && sheet && station && !c.decided) {
    // the same, but it was logged without a station
    const bare = review.lines(tx, eventId, "kind = 'bib' && via = 'phone' && sheet = {:s} && key = {:k}", { s: sheet, k: review.bibKey(type, "", bib) }, at)
      .map((l) => findOrNull(tx, "participant_status_updates", l.getString("record_id"))).filter((u) => u && !u.getString("aide_station_id") && near(u) <= EARLY_MS)[0];
    if (bare) { bare.set("aide_station_id", stationId); bare.set("aide_station_name", place); tx.save(bare); early = bare; }
  }
  if (early) {
    const own = review.lineOf(tx, early.id, "phone").line;
    review.join(tx, own, clientId);
    review.arrived(tx, eventId, { ...line, record_id: early.id, joined: own ? own.getString("client_id") : "copy" });
    if (!early.getString("form_code")) { early.set("form_code", form); tx.save(early); }
    return { ...describe(tx, p, early), joined: true };
  }

  // typed in by hand, and here already: by radio, or from a device
  const typed = hand && !isNew ? here("id != ''", EARLY_MS)[0] : null;
  if (typed) {
    const old = typed.getString("comment"), own = review.lineOf(tx, typed.id, "radio").line || review.lineOf(tx, typed.id, "phone").line;
    if (comment && old.indexOf(comment) < 0) { typed.set("comment", [old, comment].filter(Boolean).join("; ")); tx.save(typed); }
    review.arrived(tx, eventId, { ...line, record_id: typed.id, joined: own ? own.getString("client_id") : "copy" });      // own can still get its second copy
    return { ...describe(tx, p, typed), joined: true };
  }

  // Net control heard this one on the radio before the phone could send it: one entry, with the phone's time.
  let u = null;
  if (!form && waited && !c.decided) {
    // Another phone's sheet is another entry, unless the time says otherwise: a sheet code can be heard wrong.
    const from = (x) => (x.line ? x.line.getString("sheet") : ""), own = (x) => !!sheet && from(x) === sheet, phoneOf = (code) => code.replace(/\d+$/, "");
    // Review asks whether it was heard wrong, because the code said another phone's sheet. This copy is the answer.
    const asked = (r) => (near(r) > 60 * 1000 ? null : tx.findRecordsByFilter("arrivals", "record_id = {:r} && via = 'radio' && joined = 'review'", "", 1, 0, { r: r.id })[0]);
    const heard = here("via = 'radio'", HEARD_MS).map((r) => { const l = review.lineOf(tx, r.id, "radio"), line = l.line || asked(r); return { r, line, gone: l.gone && !line }; }).filter((x) => !x.gone && (!sheet || !from(x) || phoneOf(from(x)) === phoneOf(sheet) || near(x.r) <= 60 * 1000))
      .sort((a, b) => own(b) - own(a) || near(a.r) - near(b.r))[0];
    if (heard) {
      u = heard.r;
      const was = heard.line ? review.json(heard.line, "data") : null, edited = !!was && review.timeEdited(review.bibNow(tx, u), was);
      if (edited ? near(u) >= 60 * 1000 : near(u) > TIMES_DIFFER_MS) return hold(edited ? "changed" : "time", heard.line, u);
      const before = u.getString("timestamp"), old = u.getString("comment"), stamp = edited ? before : iso(at);
      u.set("timestamp", stamp); u.set("via", "both"); u.set("client_id", clientId);
      if (comment && old.indexOf(comment) < 0) u.set("comment", [old, comment].filter(Boolean).join("; "));
      tx.save(u);
      if (before !== stamp) require(`${__hooks}/lib/changes.js`).write({ app: tx, auth: e.auth, requestInfo: () => e.requestInfo() }, u, "update", { timestamp: before }, { timestamp: stamp });
      if (heard.line && heard.line.getString("joined") === "review") tx.findRecordsByFilter("reviews", "event_id = {:e} && arrival_id = {:a} && decision = ''", "", 0, 0, { e: eventId, a: heard.line.id }).forEach((x) => tx.delete(x));
      review.join(tx, heard.line, clientId);
      review.arrived(tx, eventId, { ...line, record_id: u.id, joined: heard.line ? heard.line.getString("client_id") : "copy" });
      count("here");
      return { ...describe(tx, tx.findRecordById("participants", p.id), tx.findRecordById("participant_status_updates", u.id)), isNew, joined: true };
    }
  }

  // Net control typed this one in by hand, for example after it deleted a bib that was heard wrong.
  if (!form && (waited || c.hand) && !c.decided && !isNew) {
    const made = here("via = ''", EARLY_MS).map((r) => ({ r, line: review.lineOf(tx, r.id, "").line })).filter((x) => x.line && review.json(x.line, "data").hand)[0];
    if (made) {
      u = made.r;
      const edited = review.timeEdited(review.bibNow(tx, u), review.json(made.line, "data")), old = u.getString("comment");
      if (!edited && !c.hand) u.set("timestamp", iso(at));
      u.set("client_id", clientId);
      if (comment && old.indexOf(comment) < 0) u.set("comment", [old, comment].filter(Boolean).join("; "));
      tx.save(u);
      review.join(tx, made.line, clientId);
      review.arrived(tx, eventId, { ...line, record_id: u.id, joined: made.line.getString("client_id") });
      count("here");
      return { ...describe(tx, tx.findRecordById("participants", p.id), tx.findRecordById("participant_status_updates", u.id)), isNew, joined: true };
    }
  }

  // Nobody is at two stations in the same minute: the whole form was probably saved for the wrong station.
  const elsewhere = () => {
    if (!stationId || isNew || c.anyway || c.decided || c.hand) return null;
    for (const r of tx.findRecordsByFilter("participant_status_updates", "participant_id = {:p} && update_type = {:t} && aide_station_id != '' && aide_station_id != {:s}", "", 0, 0, { p: p.id, t: type, s: stationId }).filter((x) => near(x) <= 60 * 1000)) {
      // also when one sheet was saved twice, for two stations
      const said = review.lineOf(tx, r.id, "radio").line, l = form ? review.lineOf(tx, r.id, "phone").line || (said && said.getString("form") !== form ? said : null) : said, d = l && review.json(l, "data");
      if (l && !review.bibEdited(review.bibNow(tx, r), d)) return { l, d, rec: r };
    }
    return null;
  };

  // The same line came the other way, and net control corrected or deleted it since.
  if (!c.anyway && !c.decided && (form ? sheet : waited)) {
    for (const first of review.lines(tx, eventId, "key = {:k} && via = {:v}", { k: line.key, v: form ? "phone" : "radio" }, at)) {
      const onSheet = !!sheet && first.getString("sheet") === sheet;
      if ((form && !onSheet) || Math.abs(review.ms(first.getString("at")) - at) > (onSheet ? HEARD_MS : EARLY_MS)) continue;
      const rec = findOrNull(tx, "participant_status_updates", first.getString("record_id"));
      if (!rec) return hold("deleted", first, null);
      if (review.bibEdited(review.bibNow(tx, rec), review.json(first, "data"))) return hold("changed", first, rec);
    }
  }

  const other = form || waited ? elsewhere() : null;
  if (other && !form) return hold("station", other.l, other.rec);

  p = p || bibOf(tx, eventId, bib, label);
  u = new Record(tx.findCollectionByNameOrId("participant_status_updates"));
  const values = {
    event_id: eventId, participant_id: p.id, bib_number: p.getString("bib_number"), update_type: type, aide_station_id: stationId, aide_station_name: place,
    timestamp: iso(at), comment, recorded_by: c.by, created_by: label, client_id: clientId, via: form ? "radio" : "", form_code: form,
  };
  Object.keys(values).forEach((k) => u.set(k, values[k]));
  tx.save(u);                                                // the record hook works out the rest
  const kept = c.decided ? null : review.arrived(tx, eventId, { ...line, record_id: u.id });
  if (other) {
    review.hold(tx, eventId, { kind: "bib", reason: "unheard", line: kept, recordId: u.id, mine: review.bibNow(tx, u), theirs: { ...other.d, record: other.rec.id }, sheet, form, arrivalId: kept.id });
    review.join(tx, kept, "review");
  }
  count();
  return { ...describe(tx, tx.findRecordById("participants", p.id), tx.findRecordById("participant_status_updates", u.id)), isNew };
}

/**
 * POST /api/ecs/accept-sighting { eventId, id }: a person says that a questioned entry is right.
 * Entries just before it at the same station were questioned for the same reason, so the first of them is placed and the
 * others follow from it.
 */
function acceptSighting(e) {
  const b = e.requestInfo().body || {}, eventId = String(b.eventId || "");
  access(e, eventId);
  let out;
  $app.runInTransaction((tx) => {
    const u = findOrNull(tx, "participant_status_updates", String(b.id || ""));
    const p = u && findOrNull(tx, "participants", u.getString("participant_id"));
    if (!p || u.getString("event_id") !== eventId) throw new NotFoundError("Entry not found.");
    const { places, stops, m } = matched(tx, p);
    let i = places.findIndex((s) => s.r.id === u.id);
    if (i < 0) throw new BadRequestError("This entry has no place on a course.");
    if (!m.visits[i].flag && m.visits[i].stop >= 0) {             // it fits, but stations in between did not see them
      const r = places[i].r;
      r.set("stop_id", stops[m.visits[i].stop].id); r.set("stop_fixed", true);
      tx.save(r);
    } else if (m.visits[i].flag) {
      while (i > 0 && m.visits[i - 1].flag && places[i - 1].station === places[i].station) i--;
      if (m.visits[i].guess < 0) throw new BadRequestError("This station is not on the bib's course. Change the bib's race or the entry's station.");
      const r = places[i].r;
      r.set("stop_id", stops[m.visits[i].guess].id);
      r.set("stop_fixed", true);
      tx.save(r);
    }
    out = describe(tx, tx.findRecordById("participants", p.id), tx.findRecordById("participant_status_updates", u.id));
  });
  return e.json(200, out);
}

const CHECKS = ["Checking", "Seems OK", "Resting", "No contact", "Needs help", "Search started", "Race notified", "Resolved"];
const CHECK_ENDS = { "Dropped": "DNF", "Did not start": "DNS" };

/**
 * POST /api/ecs/check { eventId, participantId, status, comment?, until?, mile?, at?, callsign?, clientId? }
 * What net control found out about a late participant. Goes in the participant's history and in the event log.
 */
function check(e) {
  const b = e.requestInfo().body || {};
  const text = (k, max) => String(b[k] === undefined || b[k] === null ? "" : b[k]).trim().slice(0, max);
  const eventId = text("eventId", 40), status = text("status", 40), clientId = text("clientId", 64), comment = text("comment", 2000);
  access(e, eventId);
  const p = findOrNull($app, "participants", text("participantId", 40));
  if (!p || p.getString("event_id") !== eventId) throw new NotFoundError("Bib not found.");
  const ends = CHECK_ENDS[status];
  if (!ends && CHECKS.indexOf(status) < 0) throw new BadRequestError("Unknown status.");
  const now = Date.now();
  const at = b.at ? Date.parse(b.at) : now;
  if (isNaN(at) || at > now + 5 * 60 * 1000) throw new BadRequestError("The time is not valid or is in the future.");
  const mile = b.mile === undefined || b.mile === null || b.mile === "" ? 0 : Number(b.mile);
  if (!isFinite(mile) || mile < 0 || mile > 10000) throw new BadRequestError("The mile is not valid.");
  let until = "";
  if (status === "Seems OK" || status === "Resting") {
    const race = findOrNull($app, "races", p.getString("race_id"));
    const t = b.until ? Date.parse(b.until) : status === "Seems OK" ? at + ((race && race.getInt("check_min")) || 60) * 60 * 1000 : NaN;
    if (isNaN(t) || t <= at || t > now + 24 * HOUR) throw new BadRequestError("Choose until when, at most 24 hours from now.");
    until = new Date(t).toISOString();
  }
  let repeated = false;
  $app.runInTransaction((tx) => {
    const review = require(`${__hooks}/lib/review.js`);
    if (review.seen(tx, eventId, clientId)) { repeated = true; return; }
    const label = e.auth.getString("label"), who = text("callsign", 40) || label;
    const u = new Record(tx.findCollectionByNameOrId("participant_status_updates"));
    const values = {
      event_id: eventId, participant_id: p.id, bib_number: p.getString("bib_number"), update_type: ends || "Check", check_status: ends ? "" : status,
      check_until: until, mile: String(ends ? 0 : mile), timestamp: new Date(at).toISOString(), comment, recorded_by: who, created_by: label, client_id: clientId,
    };
    Object.keys(values).forEach((k) => u.set(k, values[k]));
    tx.save(u);
    review.arrived(tx, eventId, { kind: "check", client_id: clientId, at, record_id: u.id });
    const tz = findOrNull(tx, "events", eventId).getString("timezone") || "America/Phoenix";
    const fmt = require(`${__hooks}/lib/tz.js`).fmtTz;
    const name = p.getString("runner_name");
    const log = new Record(tx.findCollectionByNameOrId("event_logs"));
    log.set("event_id", eventId); log.set("type", "system_event"); log.set("from_callsign", who); log.set("created_by", label);
    const made = Date.parse(b.made) || 0;                    // saved on the device before it could be sent
    if (made && made <= now && now - made > require(`${__hooks}/lib/entries.js`).LATE_MS) { log.set("created_date", new Date(made).toISOString()); log.set("received_at", new Date(now).toISOString()); }
    log.set("priority", PINNED.indexOf(status) >= 0 ? "Priority" : "Routine"); log.set("message_type", "General");
    log.set("content", `[Bib check] Bib ${p.getString("bib_number")}${name && name !== "Unknown" ? ` (${name})` : ""}: ${status}${until ? ` until ${fmt(until, tz)}` : ""}${mile && !ends ? `, seen near mile ${mile} at ${fmt(new Date(at).toISOString(), tz)}` : ""}${comment ? `. ${comment}` : ""}`);
    tx.save(log);
  });
  return e.json(200, { ok: true, repeated });
}

/** POST /api/ecs/merge-bib { eventId, bib }: one record out of several with the same bib, with all their sightings. */
function mergeBib(e) {
  const b = e.requestInfo().body || {};
  const eventId = String(b.eventId || ""), key = bibKey(eventId, b.bib || "");
  access(e, eventId);
  let merged = 0;
  $app.runInTransaction((tx) => {
    const same = tx.findRecordsByFilter("participants", "event_id = {:e}", "created_date", 0, 0, { e: eventId })
      .filter((p) => bibKey(eventId, p.getString("bib_number")) === key);
    if (same.length < 2) return;
    const keep = same.find((p) => p.getString("runner_name") !== "Unknown") || same[0];
    const rest = same.filter((p) => p.id !== keep.id);
    const notes = same.map((p) => p.getString("notes")).filter((n, i, a) => n && a.indexOf(n) === i).join("\n");
    const race = keep.getString("race_id") || (rest.find((p) => p.getString("race_id")) || { getString: () => "" }).getString("race_id");
    rest.forEach((p) => {
      tx.findRecordsByFilter("participant_status_updates", "participant_id = {:p}", "", 0, 0, { p: p.id }).forEach((u) => { u.set("participant_id", keep.id); tx.save(u); });
      tx.delete(tx.findRecordById("participants", p.id));
      merged++;
    });
    const k = tx.findRecordById("participants", keep.id);
    k.set("notes", notes); k.set("race_id", race);
    tx.save(k);
  });
  return e.json(200, { merged });
}

module.exports = { allSkipped, access, bibOf, matchVisits, progress, recompute, recomputeRace, recomputeEvent, check, acceptSighting, checkBib, sightingSaved, sighting, record, mergeBib };
