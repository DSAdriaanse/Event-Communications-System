// Working with a race's course: an ordered list of stops { station_id, mile, cutoff }.
// The same station may appear several times; each time is another visit.

const round1 = (n) => Math.round(n * 10) / 10;

/** For each stop: { visit, visits }, e.g. the 2nd of 3 visits to that station. */
export function visitNumbers(stops) {
  const total = {}, seen = {};
  stops.forEach((s) => { total[s.station_id] = (total[s.station_id] || 0) + 1; });
  return stops.map((s) => {
    seen[s.station_id] = (seen[s.station_id] || 0) + 1;
    return { visit: seen[s.station_id], visits: total[s.station_id] };
  });
}

/**
 * Run stops from..to (indexes, both included) `times` times in all. One lap is as long as the way from the stop
 * before `from` to `to`, so there has to be a stop before it (the start, usually). Cutoffs are not copied.
 */
export function repeatSection(stops, from, to, times) {
  if (from < 1 || to < from || to >= stops.length || times < 2) return stops;
  const lap = stops[to].mile - stops[from - 1].mile;
  const section = stops.slice(from, to + 1);
  const copies = [];
  for (let n = 1; n < times; n++) section.forEach((s) => copies.push({ station_id: s.station_id, mile: round1(s.mile + lap * n), cutoff: "" }));
  const added = lap * (times - 1);
  return [...stops.slice(0, to + 1), ...copies, ...stops.slice(to + 1).map((s) => ({ ...s, mile: round1(s.mile + added) }))];
}

/** Problems that keep a course from being saved, by stop index: { 3: "..." }. */
export function courseProblems(stops) {
  const out = {};
  let last = 0;
  stops.forEach((s, i) => {
    if (!s.station_id) out[i] = "Choose a station";
    else if (s.mile === "" || s.mile === null || !Number.isFinite(Number(s.mile)) || Number(s.mile) < 0) out[i] = "Enter the mile";
    else if (Number(s.mile) < last) out[i] = `Mile is before the previous stop (${last})`;
    if (Number.isFinite(Number(s.mile))) last = Math.max(last, Number(s.mile));
  });
  return out;
}
