#!/usr/bin/env node
// Times and doubles on Bulk Entry (app/src/lib/bulk.js). No server needed.
import { isEarlierDay, parseClock, sameEntry, sameRequest } from "../../app/src/lib/bulk.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const AZ = "America/Phoenix", ms = (s) => Date.parse(s + ":00-07:00"), noon = ms("2027-03-29T12:00");
const p = (s, now = noon) => { const t = parseClock(s, AZ, now); return t && new Date(t - 7 * 3600e3).toISOString().slice(5, 16); };
is("ways to type a time", ["1005", "10:05", "905", "0005"].map((x) => p(x)), ["03-29T10:05", "03-29T10:05", "03-29T09:05", "03-29T00:05"]);
is("not a time", ["", "5", "2460", "1075", "abc", "12345"].map((x) => p(x)), [null, null, null, null, null, null]);
is("later than now is yesterday", [p("2350", ms("2027-03-30T00:20")), p("1230"), p("1201")], ["03-29T23:50", "03-28T12:30", "03-29T12:01"]);
const y = (text, now) => isEarlierDay(parseClock(text, AZ, now), now, AZ);
is("called yesterday only when it is", [y("1201", noon), y("1200", noon), y("1100", noon), y("1230", noon), y("2350", ms("2027-03-30T00:20")), y("0000", ms("2027-03-29T23:59"))], [false, false, false, true, true, false]);
const u = [{ bib_number: "42a", update_type: "In", aide_station_id: "s", timestamp: new Date(noon).toISOString() }], e = (x) => !!sameEntry({ bib: "42A", type: "In", at: noon + 9 * 60e3, ...x }, "s", u);
is("the same entry", [e(), e({ at: noon + 11 * 60e3 }), e({ type: "Out" }), e({ bib: "43" }), !!sameEntry({ bib: "42a", type: "In", at: noon }, "other", u)], [true, false, false, false, false]);
const r = [{ id: 1, type: "Water", station_name: "A", status: "Pending", made_at: "", created_date: new Date(noon).toISOString() }, { id: 2, type: "Water", station_name: "A", status: "Pending", made_at: new Date(noon - 50 * 60e3).toISOString(), created_date: new Date(noon).toISOString() }], q = (x, st = "A") => sameRequest({ type: "Water", at: noon - 60 * 60e3, ...x }, st, r)?.id || 0;
is("the same request", [q(), q({ at: noon + 60e3 }), q({ at: noon - 3 * 3600e3 }), q({ type: "Food" }), q({}, "B")], [2, 1, 0, 0, 0]);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
