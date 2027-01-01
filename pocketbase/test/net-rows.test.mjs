#!/usr/bin/env node
// What net control sent by radio, laid over a station's lists for reading (app/src/lib/netRows.js), and how a station is in touch (stationLink.js).
import { withNet } from "../../app/src/lib/netRows.js";
import { connectivity, linkOf } from "../../app/src/lib/stationLink.js";
import { withEntries } from "../../app/src/lib/waitingRows.js";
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

const fq = [{ id: "f1", name: "Main", frequency_mhz: 146.52, use: "Primary Net", tone: "100.0", mode: "FM", repeater_offset: "", remarks: "High ground", sort_order: 0 }, { id: "f2", name: "Tac 2", frequency_mhz: 146.4, use: "Simplex", tone: "", mode: "FM", repeater_offset: "", sort_order: 1 }];
const FRQ = ["146.5800 | Main | use Primary Net | tone 100.0 | mode FM", "462.6750 | Use this one | offset +5.0 | tone 141.3 | mode GMRS"];
r = withNet("frequencies", fq, { ...c, state: { ...state, FRQ } });
is("a changed frequency, a new one, and one that is gone", r.map((x) => [x.id, x.name, x.frequency_mhz, x.use, x.repeater_offset, x.tone, x.mode, x.remarks, !!x.from_net]), [["f1", "Main", 146.58, "Primary Net", "", "100.0", "FM", "High ground", true], ["net-f1", "Use this one", 462.675, "", "+5.0", "141.3", "GMRS", "", true]]);
is("the same frequency is not marked", withNet("frequencies", fq, { ...c, state: { ...state, FRQ: ["146.5200 | Main | use Primary Net | tone 100.0 | mode FM"] } }), [fq[0]]);
is("as updates were written at first", withNet("frequencies", undefined, { ...c, state: { ...state, FRQ: ["146.5200 | Primary Net | Main | tone 100.0 | FM"] } }).map((x) => [x.name, x.use, x.tone, x.mode]), [["Main", "Primary Net", "100.0", "FM"]]);
is("nothing said about frequencies: the list stays", withNet("frequencies", fq, c) === fq, true);
const asg = [{ id: "a1", operator_callsign: "TEST1", station_name: "Santa Rita", role: "Station Operator", start_time: iso(-60), end_time: iso(60), status: "Active" }, { id: "a2", operator_callsign: "TEST2", station_name: "Freeman", role: "Liaison", start_time: "", end_time: "", status: "Active" }];
r = withNet("assignments", asg, { ...c, state: { ...state, ASG: ["TEST1 | Station Operator | 31DEC 1040 to 31DEC 1500", "TEST2 | Backup | 31DEC 1500 to 31DEC 2300", "TEST3"] } });
is("assignments at this station; another station's stay", r.map((x) => [x.id, x.operator_callsign, x.role, x.end_time, x.status, !!x.from_net]), [["a1", "TEST1", "Station Operator", "2026-12-31T22:00:00.000Z", "Active", true], ["a2", "TEST2", "Liaison", "", "Active", false], ["net-a1", "TEST2", "Backup", "2027-01-01T06:00:00.000Z", "Scheduled", true], ["net-a2", "TEST3", "", "", "Active", true]]);

const log = [{ id: "m1", type: "communication", created_date: "2026-12-31T18:20:20Z", content: "Road washed out | mile 47" }];
r = withNet("event_logs", log, c);
is("messages: not twice, new ones added", r.map((x) => [x.id, x.content, x.from_station]), [["m1", "Road washed out | mile 47", undefined], ["net-m1", "Ice | is low", "Freeman"]]);
const BUL = ["31DEC 1100 PRIORITY | TEST1 | 3 | All Operators | Storm watch | Wind | rain", "31DEC 1000 ROUTINE | Net Control | - | - | Road closed | Use the old one"], cb = { ...c, state: { ...state, MSG: [], BUL } };
r = withNet("bulletins", [{ id: "b1", subject: "Road closed", message: "<p>Use the <b>old</b> one</p>", created_date: "2026-12-31T17:00:30Z" }], cb);
is("bulletins: not twice, new ones added", r.map((x) => [x.id, x.subject, x.message_number, x.from_name, x.to, x.priority, x.date, x.time, x.message]), [["b1", "Road closed", null, null, null, null, null, null, "<p>Use the <b>old</b> one</p>"], ["net-u0", "Storm watch", "3", "TEST1", "All Operators", "Priority", "2026-12-31", "11:00", "<p>Wind | rain</p>"]]);
{ // withdrawn
  const off = (b) => ({ ...cb, state: { ...cb.state, BUL: b } }), W = ["31DEC 1105 ROUTINE | TEST1 | 3 | All Operators | WITHDRAWN: Storm watch | Withdrawn. No storm", "31DEC 1106 ROUTINE | TEST1 | - | - | WITHDRAWN: Road closed | Replaced by #4"], row = { id: "b1", subject: "Road closed", message: "<p>x</p>", created_date: "2026-12-31T17:00:30Z" }, say = (l) => l.map((x) => [x.id, x.subject, x.withdrawn_why || "", !!x.withdrawn_at]);
  is("withdrawn: marked where it is, in the copy and from an earlier update", say(withNet("bulletins", [row], off([...BUL, ...W]))), [["b1", "Road closed", "Replaced by #4", true], ["net-u0", "Storm watch", "Withdrawn. No storm", true]]);
  is("withdrawn, and this station never had it: one line that says so", say(withNet("bulletins", [], off(W))), [["net-u0", "Storm watch", "Withdrawn. No storm", true], ["net-u1", "Road closed", "Replaced by #4", true]]);
  is("the next one with the same subject and another number counts", say(withNet("bulletins", [], off([...BUL, W[0], "31DEC 1110 ROUTINE | TEST1 | 5 | - | Storm watch | New"]))).map((x) => x[3]), [true, false, false]);
}
is("and in the log, unless the log has it", withNet("event_logs", [{ id: "l1", type: "system_event", content: '\u{1F4CB} Bulletin Issued: "Road closed" - issued by NCO', created_date: "2026-12-31T17:00:30Z" }], cb).map((x) => [x.id, x.content]), [["l1", '\u{1F4CB} Bulletin Issued: "Road closed" - issued by NCO'], ["net-v0", "Bulletin 3: Storm watch. Wind | rain"]]);
is("an update from before there were bulletins in it", withNet("bulletins", undefined, c), []);
is("a copy that is newer than the update stays as it is", withNet("resource_requests", mine, { ...c, copyAt: now }) === mine, true);
is("made in the same minute as the copy: shown, the time of an update has no seconds", withNet("event_logs", log, { ...c, copyAt: c.at + 40e3 }).length, 2);
is("other lists without a copy: stations as known, the rest empty, never the event", [withNet("aide_stations", undefined, c), withNet("operators", undefined, c), withNet("events", undefined, c)], [stations, [], undefined]);
is("no update", withNet("resource_requests", undefined, null), undefined);

// what waits on this device, in the same lists
const id = (n) => String(n).padStart(32, "0").replace(/^0/, "a"), ent = (n, at, x) => ({ clientId: id(n) + n, eventId: "e", at, ...x }), T = (m) => iso(m);
const talk = ent(1, T(-1), { kind: "log", data: { type: "communication", content: "Hello", from_callsign: "TEST1", to_station: "ALL NET", priority: "Priority" } }), note = ent(2, T(-400), { kind: "log", data: { type: "note", content: "Shift change" } });
r = withEntries("event_logs", log, [talk, note, { ...talk, eventId: "other" }], "e", tz);
is("a waiting message and note are in the log, in the order of time, for this event only", r.map((x) => [x.content, x.type, !!x.waiting]), [["Shift change", "note", true], ["Road washed out | mile 47", "communication", false], ["Hello", "communication", true]]);
is("not twice while the server has it already", withEntries("event_logs", [{ id: talk.clientId.slice(0, 15), created_date: talk.at, content: "Hello" }], [talk], "e", tz).length, 1);
is("nothing waiting: the same list", withEntries("event_logs", log, [], "e", tz) === log, true);
const wreq = (n, item, at, x) => ent(n, at, { kind: "request", data: { type: "Water", item, station_name: "Santa Rita", priority: "Urgent", ...x } });
const wet = [wreq(3, "Bottles", "2026-12-31T18:26:30Z", { quantity: 1, unit: "case" }), wreq(4, "Cups", T(-2))];
r = withEntries("resource_requests", withNet("resource_requests", undefined, c), wet, "e", tz);
is("a request that net control answered by radio is shown once, with its status; another one waits", [r.filter((x) => /Bottles/.test(x.item)).map((x) => [x.status, !!x.waiting]), r.filter((x) => x.waiting).map((x) => [x.item, x.status, x.priority])], [[["En Route", false]], [["Cups", "Pending", "Urgent"]]]);
const wb = (n, bib, type, at, x) => ent(n, at, { bib, type, stationId: "s5", stationName: "Santa Rita", ...x });
r = withEntries("participants", p, [wb(5, "42", "In", T(-9)), wb(6, "42", "Out", T(-3)), wb(7, "7", "DNF", T(-60)), wb(8, "new1", "Completed", T(-1)), wb(9, "42", "Comment", T(0))], "e", tz);
is("bibs: the last entry counts, an older one than the server's does not, new bibs are added", r.map((x) => [x.bib_number, x.status, x.last_sighting_type || "", x.current_location_name, x.runner_name || "", !!x.waiting]), [["42", "Active", "Out", "Santa Rita", "Test", true], ["7", "Active", "", "Santa Rita", "", false], ["new1", "Completed", "Completed", "Santa Rita", "", true]]);
is("none of the lists that went in is changed", [JSON.stringify(mine) === before, p[0].last_sighting_type], [true, "Out"]);

const link = (seen, radio) => { const l = linkOf({ seen: seen === null ? "" : iso(seen), radio: radio === null ? "" : iso(radio), by: "TEST1" }, now); return l && [l.is, Math.round((now - l.since) / min)]; };
is("online, offline, radio, never", [link(-1, null), link(-12, null), link(-60, -5), link(null, -3000), link(null, null)], [["online", 1], ["offline", 12], ["radio", 5], ["radio", 3000], null]);
is("its own last entry before the connection went is not the radio", [link(-12, -11.5), link(-12, -30)], [["offline", 12], ["offline", 12]]);
const con = (seen, radio, drops = 0) => { const x = connectivity({ seen: seen === null ? "" : iso(seen), since: iso(-90), radio: radio === null ? "" : iso(radio), drops }, now); return [x.internet, Math.round((now - x.since) / min), x.how, x.heard ? Math.round((now - x.heard) / min) : null]; };
is("live since, dead since, intermittent, last heard in whatever way", [con(-1, -30), con(-12, -30), con(-1, null, 3), con(-600, -5)], [["live", 90, "internet", 1], ["dead", 12, "internet", 12], ["intermittent", 90, "internet", 1], ["dead", 600, "radio", 5]]);
is("never", [connectivity(undefined, now).internet, connectivity(undefined, now).how, connectivity(undefined, now).heard], ["never", "", 0]);
is("online wins", link(-1, 0), ["online", 1]);
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
