#!/usr/bin/env node
// Which visit a sighting belongs to (matchVisits in pb_hooks/lib/tracking.js). No server needed.
import { createRequire } from "module";
import { readFileSync } from "fs";
const mod = { exports: {} };
new Function("module", "exports", "require", readFileSync(new URL("../pb_hooks/lib/tracking.js", import.meta.url), "utf8"))(mod, mod.exports, createRequire(import.meta.url));
const { matchVisits } = mod.exports;
let failed = 0;
const H = 3600e3, course = (str) => str.split(" ").map((x, i) => ({ id: "s" + i, station: x[0], mile: Number(x.slice(1)) }));
// "A In 1.5": type In at station A, 1.5 hours after the start
const run = (stops, list, opt = {}) => {
  const seen = list.map((x) => { const [station, type, h, fix] = x.split(" "); return { station: station === "-" ? "" : station, type, t: H * 100 + Number(h) * H, fixed: !!fix, stopId: fix }; });
  const r = matchVisits(course(stops), seen, { start: H * 100, ...opt });
  return r.visits.map((v) => v.flag || v.stop).join() + " at " + r.at;
};
const is = (what, got, want) => { const ok = got === want; console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${got}, wanted ${want}`)); if (!ok) failed++; };

const line = "A0 B10 C20 D30", laps = "A0 A5 A10 A15", back = "A0 B5 C10 B15 A20";
is("in and out along a line", run(line, ["B In 3", "B Out 3.2", "C In 6", "C Out 7"]), "1,1,2,2 at 2");
is("a missed station is skipped", run(line, ["B Seen 3", "D Seen 10"]), "1,3 at 3");
is("a long rest is one visit", run(back, ["B In 2", "B Out 9", "C In 11"]), "1,1,2 at 2");
is("a double entry is one visit", run(back, ["B Seen 2", "B Seen 2.2"]), "1,1 at 1");
is("out and back", run(back, ["B Seen 2", "C Seen 4", "B Seen 6", "A Seen 8"]), "1,2,3,4 at 4");
is("out and back with the far end missed", run(back, ["B Out 2", "B In 5"]), "1,3 at 3");
is("laps", run(laps, ["A Seen 1", "A Seen 2", "A Seen 3"]), "1,2,3 at 3");
is("laps with in and out", run(laps, ["A In 1", "A Out 1.6", "A In 2.7", "A Out 2.8"]), "1,1,2,2 at 2");
is("laps where one In was missed", run(laps, ["A In 1", "A Out 1.1", "A Out 2.2"]), "1,1,2 at 2");
is("tapped out at the start line", run(laps, ["A Out 0.01", "A In 1"]), "0,1 at 1");
is("no start time: the first sighting is the first visit", run(laps, ["A Seen 5", "A Seen 6"], { start: null }), "0,1 at 1");
is("faster than anybody can run", run(line, ["B Seen 3", "D Seen 3.1", "C Seen 6"]), "1,too_soon,2 at 2");
is("a station of another race", run(line, ["B Seen 3", "X Seen 4"]), "1,off_course at 1");
is("back at an earlier station", run(line, ["C Seen 6", "B Seen 9"]), "2,backwards at 2");
is("finish without a station", run(line, ["B Seen 3", "- Completed 9"]), "1,3 at 3");
is("a visit chosen by hand", run(back, ["B Seen 2", "B Seen 2.2 s3", "A Seen 5"]), "1,3,4 at 4");
is("a fast race: bikes on a 10 mile lap", run("A0 A10 A20", ["A Seen 0.5", "A Seen 1"], { fastMph: 40 }), "1,2 at 2");
is("no course", run("", ["A Seen 1"]).replace("NaN", ""), "off_course at -1");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
