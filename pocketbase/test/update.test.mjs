#!/usr/bin/env node
// Updates from net control to a station as text, and back (app/src/lib/update.js). No server needed.
import { readMessage, writeMessage } from "../../app/src/lib/exchange.js";
import { apply, changes, readUpdate, stateFor, textOf, updateRef, writeUpdate } from "../../app/src/lib/update.js";
import { watchAll } from "../../app/src/lib/watch.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const ok = (what, v, got) => is(what, !!v || (got ?? false), true);
const tz = "America/Phoenix", now = Date.parse("2027-01-01T06:30:00Z"), eventId = "k7qxp4abcdefghi", iso = (m) => new Date(now + m * 60e3).toISOString();      // 23:30 on 31 December
const sorted = (o) => o && Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))), same = ({ bulletins: _, ...s }) => ({ ...s, due: sorted(s.due), pos: sorted(s.pos) });          // bulletins: for the server only, not in the text

const stations = [{ id: "s1", name: "Freeman", station_id: "01" }, { id: "s2", name: "Casa Blanca", station_id: "02" }, { id: "s3", name: "Santa Rita", station_id: "03" }], station = stations[1];
const races = [{ id: "r", name: "100 Mile", start_time: iso(-600), baseline_mph: 3 }], stops = [["s1", 10], ["s2", 20, iso(400)], ["s3", 30]].map(([station_id, mile, cutoff], i) => ({ id: `t${i}`, race_id: "r", station_id, mile, cutoff: cutoff || "", position: i }));
const runner = (bib, x) => ({ id: `p${bib}`, bib_number: bib, race_id: "r", status: "Active", ...x }), left = (bib, m, mph = 4) => runner(bib, { current_stop_id: "t0", current_location_station_id: "s1", last_sighting_type: "Out", last_update_date: iso(m), clock_start: iso(m), clock_mile: 10, pace_mph: mph });
const world = {
  participants: [left("42", -60), left("7", -30), left("a 5", -140), runner("88", { current_stop_id: "t0", current_location_station_id: "s1", in_since: iso(-5), clock_start: iso(-5), clock_mile: 10, pace_mph: 4, last_sighting_type: "In", last_update_date: iso(-5) }), runner("300", { current_stop_id: "t1", current_location_station_id: "s2", clock_start: iso(-20), clock_mile: 20, pace_mph: 4, last_sighting_type: "Out", last_update_date: iso(-20) }), runner("9", { status: "DNF", current_location_station_id: "s1", last_update_date: iso(-90) }), runner("500")],
  requests: [{ station_name: "Casa Blanca", type: "Water", item: "20 gallons", status: "Pending", created_date: iso(-50) }, { station_name: "Freeman", type: "Ice", item: "elsewhere", status: "Pending", created_date: iso(-50) }],
  logs: [{ type: "communication", to_station: "ALL NET", from_station: "Net Control", content: "Road washed out | mile 47", priority: "Priority", created_date: iso(-30) }, { type: "communication", to_station: "Freeman", content: "not for us", created_date: iso(-20) }, { type: "note", to_station: "ALL NET", content: "a note", created_date: iso(-20) }, { type: "communication", to_station: "ALL NET", from_station: "Casa Blanca", content: "our own", created_date: iso(-20) }, { type: "communication", to_station: "ALL NET", content: "long ago", created_date: iso(-1000) }],
  assignments: [{ operator_callsign: "TEST2", role: "Station Operator", station_name: "Casa Blanca", start_time: iso(-60), end_time: iso(600), status: "Active" }, { operator_callsign: "TEST3", station_name: "Freeman", status: "Active" }],
  frequencies: [{ name: "Main", frequency_mhz: 146.52, use: "Primary Net", mode: "FM", tone: "100.0" }],
  bulletins: [{ subject: "Road *closed*", from_name: "TEST1", to: "All Operators", message: "<p>Use &lt;the&gt; old | road</p><p>Until noon</p>", priority: "Priority", created_date: iso(-20) }, { subject: "Storm watch", message_number: "1", message: "<p>Wind</p>", created_date: iso(-3000) }],
  forms: [{ sheet: "02-A1", code: "111", station_name: "Casa Blanca", at: iso(-40), missing: "2" }, { sheet: "02-A1", code: "417", station_name: "Casa Blanca", at: iso(-30) }, { sheet: "02-A2", code: "222", station_name: "Casa Blanca", at: iso(-10), missing: "3,4" }, { sheet: "01-A1", code: "333", station_name: "Freeman", at: iso(-10) }],
};
const state = (w = world, x) => stateFor({ ...w, station, stations, races, stops, rows: watchAll(w.participants, races, stops, now), tz, t: now, ...x });
const send = (base, next, x) => writeUpdate({ ref: updateRef(station, 5), eventId, base: base ? 4 : 0, tz, station: station.name, by: "test1", lines: changes(base, next, tz), sentAt: iso(0), ...x });
const read = (t, x) => readUpdate(t, { eventId, tz, now, ...x }), got = (base, t) => { const u = read(t); return u.error || u.missing.length ? u : apply(base, Object.keys(u.lines).map(Number).sort((a, b) => a - b).map((n) => u.lines[n]), { tz, now }); };

const s = state(), text = send(null, s), u = read(text);
console.log(text);
is("the header", [u.ref, u.number, u.base, u.station, u.by, u.missing, u.sentAt], ["02-U5", 5, 0, "CASA BLANCA", "TEST1", [], now]);
is("due here, the same times as on Race Timing; one that nobody ever reported is a maybe", sorted(s.due), sorted({ 42: now + 90 * 60e3, 7: now + 120 * 60e3, "A%00205": now + 10 * 60e3, 88: 0, 500: -(now - 200 * 60e3) }));
is("only messages for this station or all, not its own, not notes, not old ones", s.MSG, ["31DEC 2300 PRIORITY | Net Control | Road washed out / mile 47"]);
is("every bulletin, however old", s.BUL, ["29DEC 2130 ROUTINE | Net Control | 1 | - | Storm watch | Wind", "31DEC 2310 PRIORITY | TEST1 | - | All Operators | Road xclosedx | Use under the over old / road / Until noon"]);
is("the text of a rich text", textOf('<h2>Shifts &amp; more</h2><table><tr><th>Day</th><th>Alex</th></tr><tr><td>Night</td><td>Sam&nbsp;L.</td></tr></table><ul><li>One</li><li><p>Two</p></li></ul><p></p><img src="data:x">a<br>b&#39;s &amp;lt;'), "Shifts & more / Day - Alex / Night - Sam L. / - One / - Two / (picture, not sent) a / b's &lt;");
{ // withdrawn and replaced: a line of its own, which also goes to a station that had the first one
  const gone = { ...world, bulletins: [{ ...world.bulletins[0], id: "b1" }, { ...world.bulletins[1], id: "b2", withdrawn_at: iso(-5), withdrawn_by: "TEST1", withdrawn_why: "No storm" }] }, n = state(gone), had = state({ ...world, bulletins: gone.bulletins.map((b) => ({ ...b, withdrawn_at: "" })) });
  is("withdrawn", [n.BUL.filter((x) => x.includes("WITHDRAWN")), n.bulletins, had.bulletins], [["31DEC 2325 ROUTINE | TEST1 | 1 | - | WITHDRAWN: Storm watch | Withdrawn. No storm"], ["b1"], ["b1", "b2"]]);
  is("the next update has only that line", changes(had, n, tz).map((l) => l.text.slice(0, 60)), ["BUL 31DEC 2325 ROUTINE | TEST1 | 1 | - | WITHDRAWN: Storm wa"]);
  is("replaced", state({ ...gone, bulletins: [{ ...gone.bulletins[1], withdrawn_why: "", replaced_by: "b9" }, { id: "b9", message_number: "4", subject: "Storm now", message: "x", created_date: iso(-4) }] }).BUL[0], "31DEC 2325 ROUTINE | TEST1 | 1 | - | WITHDRAWN: Storm watch | Replaced by #4");
}
const to = (to_station, m = -20) => ({ type: "communication", to_station, content: `to ${to_station}`, created_date: iso(m) });
is("messages to an operator who is assigned here, not to another", state({ ...world, logs: [to("test2"), to("TEST3"), to("TEST9")] }).MSG.map((x) => x.split(" | ")[2]), ["to test2"]);
is("nothing since the last update is left out, however long ago", [undefined, now - 1100 * 60e3].map((since) => state({ ...world, logs: [to("ALL NET", -1000), to("ALL NET", -1200)] }, { since }).MSG.length), [0, 1]);
const before = { ...s }; delete before.BUL;
is("an update from before there were bulletins in it", [changes(before, s, tz).map((l) => l.text.split(" ")[0]), same(got(before, send(before, s)))], [["BUL", "BUL"], same(s)]);
is("sheets that arrived completely, with the last code", s.GOT, ["02-A1 417"]);
is("its own requests, assignments, closing time, frequencies", [s.REQ, s.ASG, s.CUT, s.FRQ], [["Pending | Water: 20 gallons | 31DEC 2240"], ["TEST2 | Station Operator | 31DEC 2230 to 01JAN 0930"], ["01JAN 0610 | 100 Mile | mile 20"], ["146.5200 | Main | use Primary Net | tone 100.0 | mode FM"]]);
is("everything, over midnight and New Year", same(got(null, text)), same(s));
const all = state(world, { everyone: true });
is("last known positions", sorted(all.pos), sorted({ 42: `01 OUT ${now - 60 * 60e3}`, 7: `01 OUT ${now - 30 * 60e3}`, "A%00205": `01 OUT ${now - 140 * 60e3}`, 88: `01 IN ${now - 5 * 60e3}`, 300: `02 OUT ${now - 20 * 60e3}`, 9: `01 DNF ${now - 90 * 60e3}` }));
is("with positions", same(got(null, send(null, all))), same(all));
is("positions no longer sent", same(got(all, send(all, s))), same(s));
is("no change, no lines", changes(s, state(), tz), []);

const slow = left("55", -60, 1);
is("somebody who will get here after it closed", [state({ ...world, participants: [slow] }).due, stateFor({ ...world, station: stations[2], stations, races, stops, rows: watchAll([slow], races, stops, now), tz, t: now }).due], [{ 55: now + 540 * 60e3 }, { 55: now + 1140 * 60e3 }]);

const long = left("66", -300), at = (m, x) => stateFor({ ...world, station: stations[2], stations, races, stops: stops.map((s) => ({ ...s, cutoff: "" })), rows: watchAll([{ ...long, ...x }], races, stops.map((s) => ({ ...s, cutoff: "" })), now + m * 60e3), tz, t: now + m * 60e3 }).due;
is("late at the station before: maybe on the way to the next one", [at(0), at(-120)], [{ 66: -now }, {}]);
is("reported there after all: due as usual", at(0, { current_stop_id: "t1", clock_mile: 20, clock_start: iso(-140) }), { 66: now + 10 * 60e3 });

const later = state({ ...world, participants: [runner("42", { ...world.participants[0], current_stop_id: "t1", clock_mile: 20 }), ...world.participants.slice(1), left("77", -1)], requests: [{ ...world.requests[0], status: "En Route" }], assignments: [] }), diff = send(s, later);
console.log(diff);
is("only what changed", changes(s, later, tz).map((l) => l.text.split(" ")[0]), ["REQ", "DUE", "GONE", "ASG"]);
is("the difference gives the same as everything", same(got(s, diff)), same(later));

ok("no line is longer than 72, and only plain characters", (text + diff).split("\n").every((l) => l.length <= 72) && /^[\x20-\x7e\n]*$/.test(text));
const whole = (t) => { const r = read(t); return r.error || r.missing; };
is("quoted, on one line, in capitals, twice", [text.split("\n").map((l) => `> ${l}`).join("\r\n"), text.replace(/\n/g, " "), text.toUpperCase(), text + text].map(whole), [[], [], [], []]);
is("a wrong bib: that line only", whole(text.replace(/42\/0100/, "43/0100")).length, 1);
ok("a damaged header", /first line is damaged/.test(read(text.replace("02-U5", "02-U6")).error));
ok("another event", /another event/.test(read(text, { eventId: "zzzzz4abcdefghi" }).error));
ok("a station's message is not an update, and the other way round", (() => { const m = writeMessage({ sheet: "02-A1", eventId, tz, station: "Casa Blanca", by: "x", lines: [{ n: 1, text: "IN 31DEC 42/1405" }], sentAt: iso(0) }); return /from a station to net control/.test(read(m).error) && /update from net control/.test(readMessage(text, { eventId, tz, now }).error); })());
const have = (n) => readMessage(writeMessage({ sheet: "02-A1", eventId, tz, station: "Casa Blanca", by: "x", lines: [{ n: 1, text: "IN 31DEC 42/1405" }], sentAt: iso(0), have: n }), { eventId, tz, now });
is("a station's message says which update it has", [have(5), have(0)].map((m) => [m.have, m.by, m.missing]), [[5, "X", []], [0, "X", []]]);
is("asked for again", Object.keys(read(send(null, s, { only: [2, 3] })).lines), ["2", "3"]);

// any state to any other, and with noise on the way
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = (n) => Math.floor(rnd() * n);
const any = () => { const bibs = () => [...new Set(Array.from({ length: pick(60) }, () => String(1 + pick(600))))], l = (k) => Array.from({ length: pick(4) }, () => `${k} text ${pick(5)}`); return { due: Object.fromEntries(bibs().map((b) => [b, rnd() < 0.2 ? 0 : (rnd() < 0.3 ? -1 : 1) * (now + (pick(2000) - 900) * 60e3)])), pos: rnd() < 0.3 ? null : Object.fromEntries(bibs().map((b) => [b, `0${1 + pick(9)} ${["IN", "OUT", "DNF"][pick(3)]} ${now - pick(5000) * 60e3}`])), BUL: [], MSG: [], GOT: [], REQ: l("a"), CUT: l("b"), ASG: l("c"), FRQ: l("d") }; };
let bad = 0, noisy = 0, wrong = 0;
for (let i = 0; i < 500; i++) {
  const a = any(), b = any(), t = send(a, b), empty = (x) => (x.pos && !Object.keys(x.pos).length ? { ...x, pos: null } : x), want = JSON.stringify(same(empty(b)));
  if (JSON.stringify(same(empty(got(a, t)))) !== want) bad++;
  const n = got(a, [...t].map((c) => (rnd() < 0.0005 && c !== "\n" ? "0123456789ABCDEFG/ *|"[pick(21)] : c)).join(""));
  if (n.due) { noisy++; if (JSON.stringify(same(empty(n))) !== want) wrong++; }
}
is("500 random differences", bad, 0);
ok(`with noise: complete only when it is right (${noisy} complete, ${wrong} wrong)`, noisy > 50 && wrong === 0, [noisy, wrong]);
const crowd = state({ ...world, participants: Array.from({ length: 600 }, (_, i) => left(String(i + 1), -i % 200)) }, { everyone: true });
console.log(`     600 bibs on the way to one station, with all positions: ${send(null, crowd).length} characters`);
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
