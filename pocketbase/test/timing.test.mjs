#!/usr/bin/env node
// The timing report (app/src/lib/timing.js). No server needed.
import { assumptions, timingReport } from "../../app/src/lib/timing.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const T0 = Date.parse("2027-03-29T19:00:00Z"), t = (h) => T0 + h * 3600e3, at = (h) => new Date(t(h)).toISOString();
const races = [{ id: "a", name: "Long", start_time: at(0), baseline_mph: 3, finish_mph: 3, gate_mph: 4 }, { id: "b", name: "Short", start_time: at(20), baseline_mph: 3 }];
const stops = ["a", "b"].flatMap((r) => [0, 9, 18, 27].map((mile, i) => ({ id: r + i, station_id: "S" + i, race_id: r, position: i, mile, cutoff: r === "a" && i === 3 ? at(13) : "" })));
const stations = [0, 1, 2, 3].map((i) => ({ id: "S" + i, name: "Station " + i }));
const left = { status: "Active", race_id: "a", current_stop_id: "a1", current_location_name: "Station 1", last_sighting_type: "Out", clock_start: at(4), clock_mile: 9, last_update_date: at(4), pace_mph: 3, pace_from: 0, pace_to: 9 };
const participants = [
  { ...left, id: "1", bib_number: "10", runner_name: "Ann Example" },
  { ...left, id: "2", bib_number: "9", runner_name: "Unknown", clock_start: "", in_since: at(3), last_sighting_type: "In", last_update_date: at(3) },
  { ...left, id: "3", bib_number: "3", runner_name: "Fin", status: "Completed", last_sighting_type: "Completed", last_update_date: at(7.5) },
  { ...left, id: "4", bib_number: "4", runner_name: "Dee", status: "DNF", last_sighting_type: "DNF" },
  { id: "5", bib_number: "5", runner_name: "Nos", status: "DNS", race_id: "a" },
  { id: "6", bib_number: "600", runner_name: "Bee", status: "Active", race_id: "b" },
  { id: "7", bib_number: "7", runner_name: "Lost Race", status: "Active" },
];
const rep = (o = {}) => timingReport({ participants, stops, stations }, races, t(8), { time: (ms) => String((ms - T0) / 3600e3), ...o });
const r = rep(), bib = (b, list = r.all) => list.find((x) => x.bib === b);
is("one line per race, and bibs without one", r.summary.map((s) => s.race?.name || "-"), ["Long", "Short", "-"]);
is("everybody is counted once", r.summary.map((s) => Object.values(s.counts)), [[5, 1, 1, 0, 1, 1, 1], [1, 0, 0, 1, 0, 0, 0], [1, 0, 0, 1, 0, 0, 0]]);
is("overdue", r.overdue.map((x) => [x.bib, x.status]), [["10", "Overdue 1 h 00 min"]]);
is("behind, with the gate and the pace", r.behind.map((x) => [x.bib, x.notes[0]]), [["9", "The finish closes at 13: needs 16:40 /mi"]]);
is("in numerical order", r.all.map((x) => x.bib), ["3", "4", "5", "7", "9", "10", "600"]);
is("one race", rep({ raceId: "b" }).all.map((x) => x.bib), ["600"]);
is("last leg and average", [bib("10").pace, bib("10").average], ["20:00", "26:40"]);
is("finish time and average over the whole course", [bib("3").notes[0], bib("3").average], ["Time 7 h 30 min", "16:40"]);
is("next and due", [bib("10").next, bib("10").due, bib("9").due], ["Station 2, mi\u00a018", "7", ""]);
const a = (race, inOut) => Object.fromEntries(assumptions(race, inOut, (ms) => String((ms - T0) / 3600e3)));
is("assumptions as set", Object.values(a({ ...races[0], fast_mph: 6, late_min: 30, overdue_min: 90, margin_pct: 20, pace_source: "Course" }, true)), ["0", "20:00 /mi", "expected pace for everybody", "10:00 /mi", "15:00 /mi", "20:00 /mi", "30 min or 20% of the leg", "90 min or 20% of the leg", "4 h 00 min", "in and out"]);
is("assumptions by default", Object.values(a({}, false)), ["not set", "not set", "expected pace on the first leg, then each bib's last leg", "5:00 /mi (automatic)", "not set", "not set", "45 min", "60 min", "seen only, time at stations counts in the pace"]);
is("an unknown name is left out", bib("9").name, "");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
