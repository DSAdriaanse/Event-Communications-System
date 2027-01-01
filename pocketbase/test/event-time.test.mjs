#!/usr/bin/env node
// Days and times on the event's clock (app/src/lib/eventTime.js). No server needed.
import { formatEventDay, formatEventSpan, fromEventLocalInput, toEventLocalInput } from "../../app/src/lib/eventTime.js";
let failed = 0;
const is = (what, got, want) => { const ok = got === want; console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const AZ = "America/Phoenix", at = (x, tz = AZ) => fromEventLocalInput(x, tz);
is("weekday, date, time", formatEventDay("2027-04-03T10:45:00Z", AZ), "Sat Apr 3, 03:45");
is("the day is the one at the event, not in UTC", formatEventDay("2027-04-04T02:00:00Z", AZ), "Sat Apr 3, 19:00");
is("one day", formatEventSpan(at("2027-04-03T03:45"), at("2027-04-03T13:15"), AZ), "Sat Apr 3, 03:45 \u2192 13:15");
is("past midnight", formatEventSpan(at("2027-04-03T23:45"), at("2027-04-04T07:00"), AZ), "Sat Apr 3, 23:45 \u2192 Sun Apr 4, 07:00");
is("midnight itself", formatEventSpan(at("2027-04-04T00:00"), at("2027-04-04T09:00"), AZ), "Sun Apr 4, 00:00 \u2192 09:00");
is("the same date a year later", formatEventSpan(at("2026-04-03T10:00"), at("2027-04-03T11:00"), AZ), "Fri Apr 3, 10:00 \u2192 Sat Apr 3, 11:00");
is("only a start, only an end, nothing", [formatEventSpan(at("2027-04-03T10:00"), "", AZ), formatEventSpan("", at("2027-04-03T10:00"), AZ), formatEventSpan("", "", AZ)].join("|"), "from Sat Apr 3, 10:00|until Sat Apr 3, 10:00|");
let wrong = 0;
for (const tz of [AZ, "America/Denver", "Europe/Amsterdam", "Asia/Kolkata"]) for (let d = 1; d <= 30; d++) for (let h = 4; h < 24; h++) { const v = `2027-04-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:15`; if (toEventLocalInput(at(v, tz), tz) !== v) wrong++; }
is("what is typed in comes back the same, in four time zones", wrong, 0);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
