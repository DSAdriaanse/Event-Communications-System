#!/usr/bin/env node
// What net control sent by radio, laid over a station's lists for reading (app/src/lib/netRows.js), and how a station is in touch (stationLink.js).
import { withNet } from "../../app/src/lib/netRows.js";
import { linkOf } from "../../app/src/lib/stationLink.js";
import { requestParts } from "../../app/src/lib/update.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const tz = "America/Phoenix", now = Date.parse("2026-12-31T18:40:00Z"), iso = (m) => new Date(now + m * 60e3).toISOString(), min = 60e3;
const stations = [{ id: "s5", name: "Santa Rita", station_id: "05" }, { id: "s7", name: "Freeman", station_id: "07" }, { id: "s8", name: "Casa Blanca", station_id: "08" }];
const state = { due: {}, pos: { 42: `07 IN ${now - 20 * min}`, 7: `08 DNF ${now - 60 * min}`, "A%00205": `- SEEN ${now - 5 * min}`, 9: `08 OUT ${now - 300 * min}` }, GOT: [], CUT: [], ASG: [], FRQ: [],
  MSG: ["31DEC 1120 PRIORITY | Net Control | Road washed out / mile 47", "31DEC 1125 ROUTINE | Freeman | Ice | is low"], REQ: ["En Route | Water: 1 case Bottles | 31DEC 1126", "Pending | SAG: Test Test | 31DEC 0851 | Urgent", "FULFILLED | Water: Ice | 31DEC 1000", "Pending | Water: Ice | 31DEC 1000"] };
const c = { eventId: "e", state, at: now - 11 * min, station: { name: "Santa Rita" }, stations, tz, now, copyAt: now - 60 * min };
const req = (type, item, at, x) => ({ id: `r${item}${at}`, event_id: "e", type, item, status: "Pending", priority: "Routine", station_name: "Santa Rita", made_at: "", created_date: at, ...x });

const mine = [req("Water", "Bottles", "2026-12-31T18:26:30Z", { quantity: 1, unit: "case" }), req("Water", "Ice", "2026-12-31T17:00:10Z", { id: "i1" }), req("Water", "Ice", "2026-12-31T17:00:40Z", { id: "i2" }), req("Water", "Bottles", "2026-12-31T18:26:30Z", { id: "other", quantity: 1, unit: "case", station_name: "Freeman" })], before = JSON.stringify(mine);
let r = withNet("resource_requests", mine, c);
is("the line in an update and the record have the same words", requestParts(mine[0], tz), ["Water: 1 case Bottles", "31DEC 1126"]);
is("its own requests get the status, one line for each, another station's stay", r.map((x) => [x.id, x.status, !!x.from_net]), [[mine[0].id, "En Route", true], ["i1", "Fulfilled", true], ["i2", "Pending", true], ["other", "Pending", false], ["net-r1", "Pending", true]]);
is("one that is not here is added, with its urgency", [r[4].type, r[4].item, r[4].priority, r[4].made_at, r[4].station_name], ["SAG", "Test Test", "Urgent", "2026-12-31T15:51:00.000Z", "Santa Rita"]);
is("the list that went in is not changed", JSON.stringify(mine), before);
is("no copy at all: only what the update says", withNet("resource_requests", undefined, c).map((x) => x.status), ["En Route", "Pending", "Fulfilled", "Pending"]);
is("asked twice, the same", JSON.stringify(withNet("resource_requests", mine, c)), JSON.stringify(r));

const p = [{ id: "p42", bib_number: "42", runner_name: "Test", status: "Active", race_id: "x", last_update_date: iso(-200), current_location_name: "Casa Blanca", last_sighting_type: "Out" }, { id: "p7", bib_number: "7", status: "Active", last_update_date: iso(-10), current_location_name: "Santa Rita" }];
r = withNet("participants", p, c);
is("a newer position is shown, with the name and race that are here", [r[0].current_location_name, r[0].last_sighting_type, r[0].current_location_station_id, r[0].runner_name, r[0].race_id, r[0].id], ["Freeman", "In", "s7", "Test", "x", "p42"]);
is("an older one does not replace what is here", r[1], p[1]);
is("bibs that are not here", r.slice(2).map((x) => [x.bib_number, x.current_location_name, x.last_sighting_type, x.status]).sort(), [["9", "Casa Blanca", "Out", "Active"], ["A 5", "", "Seen", "Active"]]);
is("dropped, without a copy", withNet("participants", undefined, c).find((x) => x.bib_number === "7").status, "DNF");
is("without positions the list stays", withNet("participants", p, { ...c, state: { ...state, pos: null } }), p);

const log = [{ id: "m1", type: "communication", created_date: "2026-12-31T18:20:20Z", content: "Road washed out | mile 47" }];
r = withNet("event_logs", log, c);
is("messages: not twice, new ones added", r.map((x) => [x.id, x.content, x.from_station]), [["m1", "Road washed out | mile 47", undefined], ["net-m1", "Ice | is low", "Freeman"]]);
is("a copy that is newer than the update stays as it is", withNet("resource_requests", mine, { ...c, copyAt: now }) === mine, true);
is("other lists without a copy: stations as known, the rest empty, never the event", [withNet("aide_stations", undefined, c), withNet("operators", undefined, c), withNet("events", undefined, c)], [stations, [], undefined]);
is("no update", withNet("resource_requests", undefined, null), undefined);

const link = (seen, radio) => { const l = linkOf({ seen: seen === null ? "" : iso(seen), radio: radio === null ? "" : iso(radio), by: "TEST1" }, now); return l && [l.is, Math.round((now - l.since) / min)]; };
is("online, offline, radio, never", [link(-1, null), link(-12, null), link(-60, -5), link(null, -3000), link(null, null)], [["online", 1], ["offline", 12], ["radio", 5], ["radio", 3000], null]);
is("its own last entry before the connection went is not the radio", [link(-12, -11.5), link(-12, -30)], [["offline", 12], ["offline", 12]]);
is("online wins", link(-1, 0), ["online", 1]);
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
