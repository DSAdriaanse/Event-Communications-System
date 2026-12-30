// Drafts a course from tracks on the map: which stations does the line pass, in what order, at what mile?
// A line that comes back to a station gives that station another stop, so laps and out-and-backs work.

const RAD = Math.PI / 180, MI = 3958.8;
/** Miles between two [lng, lat] points (flat-earth approximation, fine at these distances). */
function miles(a, b) {
  const x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD);
  return Math.hypot(x, b[1] - a[1]) * RAD * MI;
}

/** The lines in an overlay: [{ key, name, coords, miles }], in file order. */
export function lineTracks(overlay) {
  const out = [];
  (overlay?.geojson?.features || []).forEach((f, i) => {
    if (f.properties?.kind !== "line") return;
    const coords = f.geometry.type === "LineString" ? f.geometry.coordinates : f.geometry.coordinates.flat();
    if (coords.length < 2) return;
    let m = 0;
    for (let k = 1; k < coords.length; k++) m += miles(coords[k - 1], coords[k]);
    out.push({ key: String(i), name: (f.properties.name || "").trim() || `Track ${out.length + 1}`, coords, miles: m });
  });
  return out;
}

const TOUCH = 0.01;      // about 50 feet: the end of one leg and the start of the next

/** Put tracks end to end where they meet. Starts from the track nothing leads into; the rest keep file order. */
export function chainTracks(tracks) {
  const left = [...tracks], out = [];
  const meets = (a, b) => miles(a.coords[a.coords.length - 1], b.coords[0]) <= TOUCH;
  while (left.length) {
    let cur = left.find((t) => !left.some((o) => o !== t && meets(o, t))) || left[0];
    while (cur) {
      out.push(cur);
      left.splice(left.indexOf(cur), 1);
      const here = cur;
      cur = left.find((t) => meets(here, t));
    }
  }
  return out;
}

/** Best guess at the course: the longest run of tracks that join end to end. Returns their keys. */
export function guessCourse(tracks) {
  let best = [], bestMiles = 0, run = [], len = 0, prev = null;
  const close = () => { if (len > bestMiles) { best = run; bestMiles = len; } };
  for (const t of chainTracks(tracks)) {
    if (prev && miles(prev.coords[prev.coords.length - 1], t.coords[0]) > TOUCH) { close(); run = []; len = 0; }
    run.push(t.key); len += t.miles; prev = t;
  }
  close();
  // An access road that happens to touch the start or finish is not a leg: drop stubs far shorter than the rest.
  const len1 = Object.fromEntries(tracks.map((t) => [t.key, t.miles]));
  const median = best.map((k) => len1[k]).sort((a, b) => a - b)[Math.floor(best.length / 2)];
  while (best.length > 2 && len1[best[0]] < median * 0.05) best = best.slice(1);
  while (best.length > 2 && len1[best[best.length - 1]] < median * 0.05) best = best.slice(0, -1);
  return best;
}

/** One line from the chosen tracks: { coords, at (mile of each point), total, gaps } */
export function joinTracks(tracks, reverse = false) {
  const chain = chainTracks(tracks);
  const coords = [], at = [], gaps = [];
  let m = 0;
  chain.forEach((t, n) => {
    if (n) {
      const d = miles(coords[coords.length - 1], t.coords[0]);
      if (d > TOUCH) gaps.push({ after: chain[n - 1].name, miles: d });
    }
    t.coords.forEach((c, k) => {
      if (k) m += miles(t.coords[k - 1], c);       // a jump between tracks adds no miles
      coords.push(c); at.push(m);
    });
  });
  if (reverse) { coords.reverse(); at.reverse(); for (let i = 0; i < at.length; i++) at[i] = m - at[i]; }
  return { coords, at, total: m, gaps };
}

/** Every pass of the line within `near` miles of a point: [{ mile, off }] in order. */
export function passes(line, lng, lat, near) {
  const { coords, at } = line;
  const kx = Math.cos(lat * RAD) * RAD * MI, ky = RAD * MI;
  const found = [];
  let cur = null;
  for (let i = 1; i < coords.length; i++) {
    const ax = (coords[i - 1][0] - lng) * kx, ay = (coords[i - 1][1] - lat) * ky;
    const bx = (coords[i][0] - lng) * kx, by = (coords[i][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off > near) continue;
    const mile = at[i - 1] + t * (at[i] - at[i - 1]);
    // still the same pass unless the line has been away for a while
    if (cur && mile - cur.last <= Math.max(0.5, near * 2)) {
      if (off < cur.off) { cur.off = off; cur.mile = mile; }
      cur.last = mile;
    } else { cur = { mile, off, last: mile }; found.push(cur); }
  }
  return found.map(({ mile, off }) => ({ mile, off }));
}

/** Stops for stations (objects with latitude and longitude) along the line: [{ station, mile, off }]. */
export function stopsAlong(line, stations, near) {
  return stations
    .filter((s) => s.latitude && s.longitude)
    .flatMap((station) => passes(line, Number(station.longitude), Number(station.latitude), near).map((p) => ({ station, ...p })))
    .sort((a, b) => a.mile - b.mile);
}

/** Waypoints near the line that no station sits on yet, with `suggested` for the likely stations. */
export function missingStations(line, tracks, overlay, stations, near) {
  const pts = (overlay?.geojson?.features || []).filter((f) => f.properties?.kind === "waypoint" && f.properties.name && f.geometry?.type === "Point");
  const free = pts
    .map((f) => ({ name: f.properties.name.trim(), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
    .filter((w) => !stations.some((s) => (s.waypoint_name || "").trim().toLowerCase() === w.name.toLowerCase()
      || (s.latitude && s.longitude && miles([Number(s.longitude), Number(s.latitude)], [w.lng, w.lat]) < 0.03)))
    .map((w) => ({ ...w, pass: passes(line, w.lng, w.lat, near)[0] }))
    .filter((w) => w.pass)
    .sort((a, b) => a.pass.mile - b.pass.mile);
  // Files that split the course into legs do it at the stations: suggest the waypoint closest to each end.
  // Otherwise every waypoint on the course is as likely as the next.
  if (tracks.length < 2) return free.map((w) => ({ ...w, suggested: true }));
  const picks = new Set();
  tracks.flatMap((t) => [t.coords[0], t.coords[t.coords.length - 1]]).forEach((end) => {
    if (stations.some((s) => s.latitude && s.longitude && miles([Number(s.longitude), Number(s.latitude)], end) <= near)) return;
    const d = (w) => miles([w.lng, w.lat], end);
    const best = free.reduce((b, w) => (!b || d(w) < d(b) ? w : b), null);
    if (best && d(best) <= near) picks.add(best.name);
  });
  return free.map((w) => ({ ...w, suggested: picks.has(w.name) }));
}

/** Fields of a new position made from a waypoint. "07 Pistol Hill" becomes ID 07, name Pistol Hill. */
export function stationFromWaypoint(w) {
  const m = /^(\d{1,3}[a-z]?)[\s.:)-]+(.+)$/i.exec(w.name);
  const name = m ? m[2].trim() : w.name;
  return {
    name, station_id: m ? m[1] : "", latitude: w.lat, longitude: w.lng,
    position_source: "Waypoint", waypoint_name: w.name, status: "Standby",
    type: /\bfinish\b/i.test(name) ? "Finish Line" : /\bstart\b/i.test(name) ? "Start Line" : "Aide Station",
  };
}
