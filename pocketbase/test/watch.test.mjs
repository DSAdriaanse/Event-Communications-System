#!/usr/bin/env node
// Who is late and who is overdue (app/src/lib/watch.js). No server needed.
import { duration, quietStations, watchAll, watchRunner } from "../../app/src/lib/watch.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const T0 = Date.parse("2027-03-29T19:00:00Z"), at = (h) => new Date(T0 + h * 3600e3).toISOString(), t = (h) => T0 + h * 3600e3;
const race = { id: "r", start_time: at(0), baseline_mph: 3 };
const course = [0, 9, 18, 27].map((mile, i) => ({ id: "s" + i, station_id: "S" + i, race_id: "r", position: i, mile, cutoff: "" }));
const out = { status: "Active", current_stop_id: "s1", clock_start: at(3), clock_mile: 9, pace_mph: 3 };
const w = (p, h, r = race, c = course) => watchRunner({ bib_number: "1", ...p }, r, c, t(h));

is("due three hours after leaving at 3 mph", w(out, 4).due, t(6));
is("40 minutes late is fine", w(out, 6 + 40 / 60).level, "ok");
is("45 minutes is late", w(out, 6.75).level, "late");
is("60 minutes is overdue", w(out, 7).level, "overdue");
is("margins per race", ["late", "overdue"].map((_, i) => w(out, 6 + [10, 20][i] / 60, { ...race, late_min: 10, overdue_min: 20 }).level), ["late", "overdue"]);
is("a share of the leg, if longer", [6.9, 7.4].map((h) => w(out, h, { ...race, margin_pct: 40 }).level), ["ok", "overdue"]);
is("in a station: no clock", w({ ...out, clock_start: "", in_since: at(3) }, 30).level, "in");
is("not seen yet: expected pace from the start", [w({}, 2).due, w({}, 2).estimated, w({}, 4.1).level], [t(3), true, "overdue"]);
is("before the start", w({}, -1).level, "waiting");
is("no start time", w({}, 2, { ...race, start_time: "" }).level, "unknown");
is("no pace to go by", w({}, 2, { ...race, baseline_mph: 0 }).level, "unknown");
is("dropped", w({ ...out, status: "DNF" }, 9), null);
is("no race", watchRunner(out, undefined, [], t(9)), null);
is("past the last stop", w({ ...out, current_stop_id: "s3", clock_mile: 27 }, 40).level, "end");
const closed = course.map((s, i) => (i === 2 ? { ...s, cutoff: at(5) } : s));
is("a station that closes before they get there is skipped", [w(out, 4, race, closed).next.id, w(out, 7, race, closed).level, w(out, 4, race, closed).skipped.map((s) => s.id)], ["s3", "ok", ["s2"]]);
is("everything closed: expected at the finish", w(out, 4, race, course.map((s) => ({ ...s, cutoff: at(1) }))).next.id, "s3");
is("seen on the trail: the clock runs from there", [w({ ...out, clock_start: at(7), clock_mile: 12 }, 8).due, w({ ...out, clock_start: at(7), clock_mile: 12 }, 8).level], [t(9), "ok"]);
is("seems OK hides them for a while", [w({ ...out, check_status: "Seems OK", check_until: at(8) }, 7.5).level, w({ ...out, check_status: "Seems OK", check_until: at(8) }, 8.1).level], ["checked", "overdue"]);
is("no contact does not", w({ ...out, check_status: "No contact" }, 7.5).level, "overdue");
is("a search stays, whatever the clock says", [w({ ...out, check_status: "Search started" }, 4).level, w({ ...out, status: "DNF", check_status: "Needs help" }, 4).level], ["pinned", "pinned"]);
const rows = watchAll([{ ...out, bib_number: "10", race_id: "r" }, { ...out, bib_number: "2", race_id: "r" }, { ...out, bib_number: "3", race_id: "r", clock_start: at(2) }, { ...out, bib_number: "4", race_id: "r", check_status: "Needs help" }], [race], course, t(7.5));
is("most urgent first, then the longest", rows.map((r) => r.p.bib_number), ["4", "3", "2", "10"]);
is("three overdue at one station", quietStations(rows), [{ station_id: "S2", count: 3 }]);
is("durations", [duration(65 * 60e3), duration(-5 * 60e3)], ["1 h 05 min", "5 min"]);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
