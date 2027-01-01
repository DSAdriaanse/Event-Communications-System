// The timing report: how everybody is doing at one moment. Pure, and the same rows go on the screen and on paper.
import { DEFAULTS, duration, watchAll } from "./watch.js";
import { formatPace } from "./pace.js";

const HOUR = 3600 * 1000;
const ENDED = { Completed: "Finished", DNF: "Dropped", Withdrawn: "Dropped", DNS: "Did not start" };
const TYPE = { Completed: "Finish" };
export const COUNTS = ["Bibs", "On the course", "In a station", "Not started", "Finished", "Dropped", "Did not start"];

/** What the numbers of a race rest on, as set on the Races page: [[label, value]]. The defaults are the same as in pb_hooks/lib/tracking.js. */
export function assumptions(race, inOut, time) {
  const start = Date.parse(race.start_time) || null, set = (mph) => formatPace(mph) || "not set";
  const late = race.late_min || DEFAULTS.late_min, overdue = Math.max(race.overdue_min || DEFAULTS.overdue_min, late);
  return [
    ["Start", start ? time(start) : "not set"],
    ["Expected pace", set(race.baseline_mph)],
    ["Projected with", race.pace_source === "Course" && race.baseline_mph ? "expected pace for everybody" : "expected pace on the first leg, then each bib's last leg"],
    ["Too fast", race.fast_mph ? formatPace(race.fast_mph) : `${formatPace(race.baseline_mph * 2.5 || 12)} (automatic)`],
    ["Fastest reasonable to the next gate", set(race.gate_mph)],
    ["Fastest reasonable to the finish", set(race.finish_mph)],
    ["Late after", `${late} min${race.margin_pct ? ` or ${race.margin_pct}% of the leg` : ""}`],
    ["Overdue after", `${overdue} min${race.margin_pct ? ` or ${race.margin_pct}% of the leg` : ""}`],
    ...(inOut ? [["Too long in a station after", duration((race.station_max_min || DEFAULTS.station_max_min) * 60000)]] : []),
    ["Entries", inOut ? "in and out" : "seen only, time at stations counts in the pace"],
  ];
}

/** Where a bib is, one of COUNTS. Each bib is in exactly one of them. */
export function place(p, race, t) {
  if (ENDED[p.status]) return ENDED[p.status];
  if (p.in_since) return "In a station";
  if (p.clock_start || p.current_stop_id || p.last_sighting_type) return "On the course";
  return race && Date.parse(race.start_time) <= t ? "On the course" : "Not started";
}

/**
 * data: { participants, stops, stations }   opt: { raceId, time: ms -> text }
 * Returns { summary: [{ race, counts: {...}, overdue, behind, late }], overdue, behind, all }, the last three lists of rows in bib order:
 *   { id, bib, name, race, status, tone: "bad" | "warn" | "", notes: [text], last, mile, pace, average, next, due, needNext, needFinish }
 * Everything but tone and notes is text, "" when there is nothing to say.
 */
export function timingReport(data, races, t, { raceId = "", time }) {
  const participants = data.participants.filter((p) => !raceId || p.race_id === raceId);
  const watched = new Map(watchAll(participants, races, data.stops, t).map((r) => [r.p.id, r.w]));
  const station = (id) => data.stations.find((s) => s.id === id)?.name || "deleted station";

  const rows = participants.map((p) => {
    const race = races.find((r) => r.id === p.race_id), w = watched.get(p.id), where = place(p, race, t);
    const start = Date.parse(race?.start_time) || null, end = p.status === "Completed" && p.last_sighting_type === "Completed" ? Date.parse(p.last_update_date) : null;
    const course = data.stops.filter((s) => s.race_id === p.race_id), total = course.length ? Math.max(...course.map((s) => s.mile)) : 0;
    const mile = end ? total : p.clock_mile || 0, seen = end || Date.parse(p.clock_start || p.in_since) || null;
    const row = {
      id: p.id, p, race, w, bib: p.bib_number, name: p.runner_name === "Unknown" ? "" : p.runner_name || "", status: where, tone: "", notes: [],
      last: p.last_sighting_type ? `${TYPE[p.last_sighting_type] || p.last_sighting_type}${p.current_location_name && p.last_sighting_type !== "Completed" ? ` ${p.current_location_name}` : ""}, ${time(Date.parse(p.last_update_date))}` : "",
      mile, pace: formatPace(p.pace_mph, ""), average: start && mile > 0 && seen > start ? formatPace(mile / ((seen - start) / HOUR), "") : "",
      next: "", due: "", needNext: "", needFinish: "",
    };
    if (end && start) row.notes.push(`Time ${duration(end - start)}`);
    if (w?.level === "overdue" || w?.level === "late") { row.status = `${w.level === "overdue" ? "Overdue" : "Late"} ${duration(w.late)}`; row.tone = w.level === "overdue" ? "bad" : "warn"; }
    if (w?.level === "long") { row.status = `In a station for ${duration(t - w.since)}`; row.tone = "warn"; }
    if (w?.level === "pinned") { row.status = p.check_status; row.tone = "bad"; }
    if (w?.plan) {
      const need = (g) => (!g || !g.close ? "" : g.close <= t ? "closed" : formatPace(g.need, ""));
      row.next = w.next ? `${station(w.next.station_id)}, mi\u00a0${w.next.mile}` : "";
      row.due = w.due ? time(w.due) : "";
      row.needNext = need(w.gate);
      row.needFinish = need(w.plan.find((g) => g.kind === "finish"));
      (w.behind || []).forEach((g) => {
        const name = g.kind === "finish" ? "The finish" : station(g.stop.station_id);
        row.notes.push(g.pace ? `${name} closes at ${time(g.close)}: needs ${formatPace(g.pace)}` : `${name} closed at ${time(g.close)} without them`);
      });
    }
    if (p.check_status && !ENDED[p.status]) row.notes.push(`${p.check_status}${p.check_until ? ` until ${time(Date.parse(p.check_until))}` : ""}, ${p.check_by || "?"} at ${time(Date.parse(p.check_at))}${p.check_comment ? `: ${p.check_comment}` : ""}`);
    if (p.odd_flag) row.notes.push("Last entry is questioned");
    return row;
  }).sort((a, b) => a.bib.localeCompare(b.bib, undefined, { numeric: true }));

  const isOverdue = (r) => r.w?.level === "overdue" || r.w?.level === "pinned", isBehind = (r) => !!r.w?.behind, isLong = (r) => r.w?.level === "long";

  const groups = [...races.filter((r) => !raceId || r.id === raceId), ...(rows.some((r) => !r.race) ? [undefined] : [])];
  const summary = groups.map((race) => {
    const of = rows.filter((r) => r.race === race), counts = Object.fromEntries(COUNTS.map((c) => [c, 0]));
    of.forEach((r) => { counts.Bibs++; counts[place(r.p, race, t)]++; });
    return { race, counts, overdue: of.filter(isOverdue).length, behind: of.filter(isBehind).length, late: of.filter((r) => r.w?.level === "late").length, long: of.filter(isLong).length };
  });
  return {
    summary,
    overdue: rows.filter(isOverdue),
    long: rows.filter(isLong),
    behind: rows.filter(isBehind),
    all: rows,
  };
}
