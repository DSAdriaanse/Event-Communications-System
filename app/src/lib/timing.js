// The timing report: how everybody is doing at one moment. Pure, and the same rows go on the screen and on paper.
import { duration, watchAll } from "./watch.js";
import { formatPace } from "./pace.js";

const HOUR = 3600 * 1000;
const ENDED = { Completed: "Finished", DNF: "Dropped", Withdrawn: "Dropped", DNS: "Did not start" };
const TYPE = { Completed: "Finish" };
export const COUNTS = ["Bibs", "On the course", "In a station", "Not started", "Finished", "Dropped", "Did not start"];

/** Where a bib is, one of COUNTS. Each bib is in exactly one of them. */
export function place(p, race, t) {
  if (ENDED[p.status]) return ENDED[p.status];
  if (p.in_since) return "In a station";
  if (p.clock_start || p.current_stop_id || p.last_sighting_type) return "On the course";
  return race && Date.parse(race.start_time) <= t ? "On the course" : "Not started";
}

/**
 * data: { participants, stops, stations }   opt: { raceId, sort: "bib" | "place", time: ms -> text }
 * Returns { summary: [{ race, counts: {...}, overdue, behind, late }], overdue, behind, all }, the last three lists of rows:
 *   { id, bib, name, race, status, tone: "bad" | "warn" | "", notes: [text], last, mile, pace, average, next, due, needNext, needFinish }
 * Everything but tone and notes is text, "" when there is nothing to say.
 */
export function timingReport(data, races, t, { raceId = "", sort = "bib", time }) {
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
  });

  const byBib = (a, b) => a.bib.localeCompare(b.bib, undefined, { numeric: true });
  const order = (r) => races.indexOf(r.race) >>> 0;       // bibs without a race come last
  const RANK = { Finished: 0, Dropped: 2, "Did not start": 3 };
  const finish = (r) => (r.p.status === "Completed" ? Date.parse(r.p.last_update_date) || Infinity : 0);
  const byPlace = (a, b) => order(a) - order(b) || (RANK[ENDED[a.p.status]] ?? 1) - (RANK[ENDED[b.p.status]] ?? 1) || finish(a) - finish(b) || b.mile - a.mile
    || (Date.parse(a.p.clock_start || a.p.in_since) || Infinity) - (Date.parse(b.p.clock_start || b.p.in_since) || Infinity) || byBib(a, b);
  const isOverdue = (r) => r.w?.level === "overdue" || r.w?.level === "pinned", isBehind = (r) => !!r.w?.behind;
  const closes = (r) => Math.min(...r.w.behind.map((g) => g.close));

  const groups = [...races.filter((r) => !raceId || r.id === raceId), ...(rows.some((r) => !r.race) ? [undefined] : [])];
  const summary = groups.map((race) => {
    const of = rows.filter((r) => r.race === race), counts = Object.fromEntries(COUNTS.map((c) => [c, 0]));
    of.forEach((r) => { counts.Bibs++; counts[place(r.p, race, t)]++; });
    return { race, counts, overdue: of.filter(isOverdue).length, behind: of.filter(isBehind).length, late: of.filter((r) => r.w?.level === "late").length };
  });
  return {
    summary,
    overdue: rows.filter(isOverdue).sort((a, b) => (b.w.level === "pinned") - (a.w.level === "pinned") || (b.w.late || 0) - (a.w.late || 0) || byBib(a, b)),
    behind: rows.filter(isBehind).sort((a, b) => closes(a) - closes(b) || byBib(a, b)),
    all: rows.sort(sort === "place" ? byPlace : byBib),
  };
}
