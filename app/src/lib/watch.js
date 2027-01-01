// Who is late, who is overdue. Pure: the server keeps when and where a participant set off and their pace (pocketbase/pb_hooks/lib/tracking.js);
// this compares it with the clock, so nothing has to be entered for somebody to become late.

const MIN = 60 * 1000, HOUR = 60 * MIN;
export const DEFAULTS = { late_min: 45, overdue_min: 60, check_min: 60, station_max_min: 240 };
export const PINNED = ["Needs help", "Search started"];
const SNOOZES = ["Seems OK", "Resting"];

/**
 * One participant now. Returns null when there is nothing to watch: no race or course, dropped, finished.
 *   level    pinned (needs help, search) | overdue | late | checked (seems OK or resting, for now) | ok | in (at a station)
 *            | long (in a station for longer than the race's limit: still there, or was an OUT missed?) | waiting (race not started) | unknown (no pace to go by, or no start time) | end (past the last stop)
 *   next     the stop they are expected at; skipped: stops that will have closed before they can get there
 *   behind   null, or why they are not expected to make a closing gate (see gates below); leaveBy: ms, for somebody in a station
 *   plan     what lies ahead: [{ kind: "next" | "gate" | "finish", stop, arrive, close, need, max }]. arrive: ms at their own pace, for
 *            somebody in a station if they left now. need: the mph it takes to be there before it closes. gate is the next stop
 *            with a closing time, when that is not the next stop.
 *   gate     the same for the first gate that is still open, even if they are not expected to make it, or null
 *   due      ms, late: ms past it (negative = still to come), pace, estimated: true when it is the race's expected pace. That is used until a bib has
 *            a leg of their own, or always if the race says so (pace_source "Course")
 */
export function watchRunner(p, race, course, t) {
  const pinned = PINNED.includes(p.check_status);
  const active = !p.status || p.status === "Active";
  if (!race || !course.length || !active) return pinned ? { level: "pinned" } : null;

  const at = course.findIndex((s) => s.id === p.current_stop_id);
  const started = !!(p.clock_start || p.in_since);
  const start = Date.parse(race.start_time) || null;
  const from = Date.parse(p.clock_start) || (started ? null : start);
  const mile = started ? p.clock_mile || 0 : 0;
  const out = { at: at >= 0 ? course[at] : null, seen: started, from, mile };
  const level = (l) => ({ ...out, level: pinned ? "pinned" : l });

  const ahead = course.filter((s, i) => i > at && s.mile > mile);
  if (!ahead.length) return level(started ? "end" : "unknown");
  out.next = ahead[0];
  out.estimated = !p.pace_mph || (race.pace_source === "Course" && race.baseline_mph > 0);
  out.pace = (out.estimated ? race.baseline_mph : p.pace_mph) || 0;
  if (p.in_since) {
    gates(out, race, course, ahead, t, mile);
    plan(out, race, course, ahead, t, mile, (s) => t + ((s.mile - mile) / out.pace) * HOUR);
    const since = Date.parse(p.in_since), long = t - since >= (race.station_max_min || DEFAULTS.station_max_min) * MIN;
    const told = SNOOZES.includes(p.check_status) && Date.parse(p.check_until) > t;
    return { ...level(!long ? "in" : told ? "checked" : "long"), since };
  }
  if (!from) return level("unknown");
  if (!started && t < from) return level("waiting");

  if (!out.pace) return level("unknown");
  const arrive = (s) => from + ((s.mile - mile) / out.pace) * HOUR;
  // nobody may be left at a station that closed: look for them at the next one that is open, or at the finish
  const open = ahead.find((s, i) => i === ahead.length - 1 || !s.cutoff || arrive(s) <= Date.parse(s.cutoff));
  const now = Math.min(mile + ((t - from) / HOUR) * out.pace, ahead[0].mile);
  gates(out, race, course, ahead, t, now);
  out.next = open;
  out.skipped = ahead.slice(0, ahead.indexOf(open));
  out.due = arrive(open);
  out.late = t - out.due;
  // somebody who is late is at best about to arrive, so everything after the next stop moves along with the clock
  plan(out, race, course, ahead, t, now, (s) => (s === open ? out.due : Math.max(out.due, t) + ((s.mile - open.mile) / out.pace) * HOUR));

  const share = ((race.margin_pct || 0) / 100) * (out.due - from);
  const lateAfter = Math.max((race.late_min || DEFAULTS.late_min) * MIN, share);
  const overdueAfter = Math.max((race.overdue_min || DEFAULTS.overdue_min) * MIN, share, lateAfter);
  const l = out.late >= overdueAfter ? "overdue" : out.late >= lateAfter ? "late" : "ok";
  if (l !== "ok" && SNOOZES.includes(p.check_status) && Date.parse(p.check_until) > t) return level("checked");
  return level(l);
}

/**
 * Can they still make the gates? Fills in out.behind and out.leaveBy. `mile` is where they are now, or where they should be at
 * their own pace when they are out on the course. That is never past the next station, so somebody who does not turn up falls
 * behind as time goes by.
 *   behind: [{ kind: "closed" | "gate" | "finish", stop, close (ms), pace: the mph it would take }]
 *     closed  the next station closed without them   gate, finish  it would take more than the race's fastest reasonable pace
 */
function gates(out, race, course, ahead, t, mile) {
  const close = (s) => Date.parse(s.cutoff) || null;
  const last = course[course.length - 1];
  const behind = [], leave = [];
  const closed = ahead.find((s) => s !== last && close(s) && close(s) <= t);
  if (closed) behind.push({ kind: "closed", stop: closed, close: close(closed) });
  const test = (kind, stop, max) => {
    if (!stop) return;
    const miles = Math.max(0, stop.mile - mile), left = (close(stop) - t) / HOUR;
    if (left <= 0) { behind.push({ kind, stop, close: close(stop), pace: null }); return; }
    if (!max) return;
    leave.push(close(stop) - (miles / max) * HOUR);
    if (miles / left > max) behind.push({ kind, stop, close: close(stop), pace: miles / left });
  };
  test("gate", ahead.find((s) => s !== last && close(s) > t), race.gate_mph);
  test("finish", close(last) ? last : null, race.finish_mph);
  out.behind = behind.length ? behind : null;
  out.leaveBy = leave.length ? Math.min(...leave) : null;
}

/** The next stop, the next closing gate and the finish: when they would get there and what it takes to be in time. */
function plan(out, race, course, ahead, t, mile, arrive) {
  const last = course[course.length - 1], close = (s) => Date.parse(s.cutoff) || null;
  const row = (kind, stop) => {
    const left = close(stop) ? (close(stop) - t) / HOUR : 0, miles = stop.mile - mile;
    return { kind, stop, arrive: out.pace ? arrive(stop) : null, close: close(stop), need: left > 0 && miles > 0 ? miles / left : null, max: (stop === last ? race.finish_mph : race.gate_mph) || 0 };
  };
  const gate = ahead.find((s) => s !== last && close(s) > t);
  out.gate = gate ? row("gate", gate) : null;
  out.plan = [row(out.next === last ? "finish" : "next", out.next)];
  if (gate && gate !== out.next && gate.mile > out.next.mile) out.plan.push(row("gate", gate));
  if (out.next !== last) out.plan.push(row("finish", last));
}

const ORDER = ["pinned", "overdue", "long", "late", "checked", "in", "ok", "waiting", "unknown", "end"];

/** The participants, with those who were seen where they can hardly be as they stand without that entry (server: skipped in lib/tracking.js). */
export const withoutSkipped = (participants, skipped) => (skipped?.length ? participants.map((p) => { const s = skipped.find((x) => x.id === p.id); return s ? { ...p, ...s } : p; }) : participants);

/** Everybody who is watched, most urgent first: [{ p, race, w }]. */
export function watchAll(participants, races, stops, t) {
  const byRace = {};
  stops.forEach((s) => { (byRace[s.race_id] ||= []).push(s); });
  Object.values(byRace).forEach((c) => c.sort((a, b) => a.position - b.position));
  return participants
    .map((p) => { const race = races.find((r) => r.id === p.race_id); return { p, race, w: watchRunner(p, race, byRace[p.race_id] || [], t) }; })
    .filter((x) => x.w)
    .sort((a, b) => ORDER.indexOf(a.w.level) - ORDER.indexOf(b.w.level) || (a.w.due ?? a.w.since ?? Infinity) - (b.w.due ?? b.w.since ?? Infinity) || a.p.bib_number.localeCompare(b.p.bib_number, undefined, { numeric: true }));
}

/** Late or overdue, and nobody said that they are all right for now: what somebody has to look at. */
export const lateOnes = (rows) => rows.filter(({ w }) => w.level === "overdue" || w.level === "late");

const QUIET_MS = 45 * 60 * 1000;
/**
 * Stations that may have gone quiet: several participants overdue there at once, or one while nothing came in from there for 45 minutes.
 * reports: { station id: when the server last got an entry from there }. [{ station_id, count, silent: ms or null (never) }]
 */
export function quietStations(rows, min = 3, reports = null, t = 0) {
  const n = {};
  rows.forEach(({ w }) => { if (w.level === "overdue") n[w.next.station_id] = (n[w.next.station_id] || 0) + 1; });
  const list = Object.entries(n);
  if (!reports) return list.filter(([, count]) => count >= min).map(([station_id, count]) => ({ station_id, count }));
  return list.map(([station_id, count]) => ({ station_id, count, silent: reports[station_id] ? Math.max(0, t - Date.parse(reports[station_id])) : null }))
    .filter((q) => q.count >= min || q.silent === null || q.silent >= QUIET_MS);
}

/** Stations where somebody is logged in for too long, while nothing came in from there for 45 minutes. Same rows as quietStations. */
export function silentStations(rows, reports, t) {
  const n = {};
  rows.forEach(({ w }) => { if (w.level === "long" && w.at) n[w.at.station_id] = (n[w.at.station_id] || 0) + 1; });
  return Object.entries(n).map(([station_id, count]) => ({ station_id, count, silent: reports[station_id] ? Math.max(0, t - Date.parse(reports[station_id])) : null }))
    .filter((q) => q.silent === null || q.silent >= QUIET_MS);
}

/** Races where several bibs were logged too soon and nobody has a good entry yet: more likely the start time is wrong. [{ race, count }] */
export function doubtfulStarts(rows, min = 3) {
  const n = new Map();
  rows.forEach(({ p, race }) => { if (race && p.odd_flag === "too_soon" && !p.current_stop_id) n.set(race, (n.get(race) || 0) + 1); });
  return [...n].filter(([race, count]) => count >= min && !rows.some((r) => r.race === race && r.p.current_stop_id)).map(([race, count]) => ({ race, count }));
}

/** 65 minutes: "1 h 05 min". */
export function duration(ms) {
  const m = Math.round(Math.abs(ms) / MIN);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}
