// Numbers about the whole event, for the Dashboard: what everybody did together. Worked out in the database; nothing is stored. Bibs, no names.
const HOUR = 3600000, QUIET_H = 2;
const PLACES = "('Seen','In','Out','DNF','Completed','Withdrawn')";

/** GET /api/ecs/event-stats?eventId= */
function eventStats(e) {
  const id = String(e.request.url.query().get("eventId") || "");
  require(`${__hooks}/lib/tracking.js`).access(e, id);
  return e.json(200, statsOf($app, id, Date.now()));
}

function statsOf(app, id, now) {
  const ago = (h) => new Date(now - h * HOUR).toISOString();
  const all = (sql, more) => { const l = arrayOf(new DynamicModel({ j: "" })); app.db().newQuery(sql).bind({ e: id, ...more }).all(l); return l.map((x) => JSON.parse(x.j)); };
  const since = (col) => `datetime(${col}) > datetime({:t})`;

  const s = all(`SELECT json_object('all', COUNT(*), 'hour', COALESCE(SUM(${since("timestamp")}), 0), 'radio', COALESCE(SUM(via IN ('radio','both')), 0), 'people', COUNT(DISTINCT NULLIF(UPPER(TRIM(recorded_by)), ''))) AS j FROM participant_status_updates WHERE event_id = {:e} AND update_type IN ${PLACES}`, { t: ago(1) })[0];
  const m = all(`SELECT json_object('all', COUNT(*), 'hour', COALESCE(SUM(${since("created_date")}), 0)) AS j FROM event_logs WHERE event_id = {:e} AND type = 'communication'`, { t: ago(1) })[0];
  const r = all("SELECT json_object('all', COUNT(*), 'done', COALESCE(SUM(status = 'Fulfilled'), 0), 'open', COALESCE(SUM(status NOT IN ('Fulfilled','Cancelled')), 0)) AS j FROM resource_requests WHERE event_id = {:e}")[0];
  const stations = all(`SELECT json_object('id', s.id, 'name', s.name, 'n', COUNT(u.id), 'last', COALESCE(SUM(datetime(u.timestamp) > datetime({:t})), 0)) AS j FROM aide_stations s LEFT JOIN participant_status_updates u ON u.aide_station_id = s.id AND u.event_id = s.event_id AND u.update_type IN ${PLACES} WHERE s.event_id = {:e} AND s.type != 'Net Control' GROUP BY s.id`, { t: ago(QUIET_H) });
  const people = all(`SELECT json_object('bib', p.bib_number, 'race', p.race_id, 'status', p.status, 'seen', p.current_stop_id != '' OR p.last_sighting_type != '', 'pace', p.pace_mph, 'odd', p.odd_flag != '', 'at', p.last_update_date, 'mile', t.mile, 'place', p.current_location_name) AS j FROM participants p LEFT JOIN race_stops t ON t.id = p.current_stop_id WHERE p.event_id = {:e}`);
  const races = all("SELECT json_object('id', r.id, 'name', r.name, 'label', r.label, 'first', (SELECT MIN(mile) FROM race_stops WHERE race_id = r.id), 'length', (SELECT MAX(mile) FROM race_stops WHERE race_id = r.id)) AS j FROM races r WHERE r.event_id = {:e} ORDER BY r.sort_order, r.name");

  const count = (f) => people.filter(f).length, active = (p) => !p.status || p.status === "Active", when = (p) => Date.parse(String(p.at || "").replace(" ", "T")) || Infinity;
  // one typing error must not move it: questioned entries do not count, and the middle one is taken instead of the average
  const paces = people.filter((p) => p.pace > 0 && !p.odd).map((p) => p.pace).sort((a, b) => a - b), half = Math.floor(paces.length / 2);
  const first = {};
  races.forEach((x) => { first[x.id] = x.first || 0; });
  const busiest = stations.slice().sort((a, b) => b.n - a.n)[0];
  return {
    at: new Date(now).toISOString(),
    participants: { all: people.length, course: count((p) => active(p) && p.seen), finished: count((p) => p.status === "Completed"), stopped: count((p) => p.status === "DNF" || p.status === "Withdrawn"), dns: count((p) => p.status === "DNS") },
    entries: { all: s.all, hour: s.hour, radio: s.radio, people: s.people }, messages: m, requests: r,
    stations: { all: stations.length, reporting: stations.filter((x) => x.last > 0).length, hours: QUIET_H, busiest: busiest && busiest.n ? { name: busiest.name, n: busiest.n } : null },
    miles: Math.round(people.reduce((n, p) => n + (p.mile !== null && !p.odd ? Math.max(0, p.mile - (first[p.race] || 0)) : 0), 0)),
    pace: paces.length ? (paces.length % 2 ? paces[half] : (paces[half - 1] + paces[half]) / 2) : 0,
    // the first at the finish, or whoever is farthest; at the same place the one who was there first
    front: races.map((x) => {
      const in_ = people.filter((p) => p.race === x.id), done = in_.filter((p) => p.status === "Completed").sort((a, b) => when(a) - when(b))[0];
      const far = in_.filter((p) => active(p) && !p.odd && p.mile !== null && p.mile > (x.first || 0)).sort((a, b) => b.mile - a.mile || when(a) - when(b))[0], lead = done || far;
      return lead ? { race: x.label || x.name, bib: lead.bib, finished: !!done, mile: done ? x.length : far.mile, place: lead.place, at: lead.at } : null;
    }).filter(Boolean),
  };
}

module.exports = { eventStats, statsOf };
