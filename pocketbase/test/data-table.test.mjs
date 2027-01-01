// The tables of the Event Data Editor (app/src/lib/dataTable.js). Run: node pocketbase/test/data-table.test.mjs
import assert from "node:assert/strict";
import { blank, fromText, headings, isChanged, problems, readCells, readFile, readTime, tableOf, TABLES, toCsv, toSave, toText, withServer } from "../../app/src/lib/dataTable.js";
import { createRequire } from "node:module";

const tz = "America/Phoenix", ops = tableOf("operators"), sta = tableOf("aide_stations"), asg = tableOf("assignments"), frq = tableOf("frequencies"), col = (t, f) => t.columns.find((c) => c.f === f);
const ctx = { tz, lists: { license_class: ["Technician", "General"], role: ["Net Control Operator", "Station Operator"], operator_status: ["Available"], station_type: ["Aide Station"], station_status: ["Active"], frequency_mode: ["FM"], frequency_use: ["Tactical"] },
  operators: [{ callsign: "TEST1", full_name: "Sam Lee" }, { callsign: "TEST2", full_name: "Alex Roe" }], stations: [{ name: "Casa Blanca", station_id: "02" }], frequencies: [{ id: "f1", name: "Main" }, { id: "f2", name: "Twin" }, { id: "f3", name: "twin" }], waypoints: [{ name: "Overlook", lat: 33.5, lng: -111.5 }] };

// times as people write them, month first, in the time of the event
for (const [a, b] of [["2027-04-03 18:30", "2027-04-03T18:30"], ["2027-4-3T6:05", "2027-04-03T06:05"], ["4/3/2027 6:30 PM", "2027-04-03T18:30"], ["4/3/27 12:00 am", "2027-04-03T00:00"], ["4/3/2027, 12:15 p.m.", "2027-04-03T12:15"], ["4/3/2027 1830", "2027-04-03T18:30"], ["4/3/2027 18:30:00", "2027-04-03T18:30"],
  ["13/3/2027 10:00", null], ["2/30/2027 10:00", null], ["4/3/2027", null], ["18:30", null], ["4/3/2027 25:00", null], ["4/3/2027 13:00 PM", null], ["soon", null]]) assert.equal(readTime(a), b, a);
assert.equal(fromText(col(asg, "start_time"), "4/3/2027 6:30 PM", ctx).value, "2027-04-04T01:30:00.000Z");
assert.equal(toText(col(asg, "start_time"), "2027-04-04T01:30:00.000Z", ctx), "2027-04-03 18:30");

// one cell
const cell = (t, f, x) => fromText(col(t, f), x, ctx);
assert.deepEqual(cell(ops, "callsign", " test9 "), { value: "TEST9", text: "TEST9" }); assert.ok(cell(ops, "callsign", "").error); assert.deepEqual(cell(ops, "license_class", "general").value, "General"); assert.ok(cell(ops, "license_class", "Extra").error);
assert.deepEqual(cell(ops, "default_mode", "net control"), { value: "nco", text: "Net Control" }); assert.deepEqual(cell(ops, "certifications", "ICS-100, ICS-200;  CPR").value, ["ICS-100", "ICS-200", "CPR"]);
assert.equal(cell(asg, "operator_callsign", "test1").value, "TEST1"); assert.equal(cell(asg, "operator_callsign", "sam lee").value, "TEST1"); assert.equal(cell(asg, "station_name", "02").value, "Casa Blanca"); assert.ok(/Save it there/.test(cell(asg, "station_name", "Nowhere").error));
assert.equal(cell(sta, "primary_frequency_id", "main").value, "f1"); assert.ok(/2 frequencies/.test(cell(sta, "primary_frequency_id", "Twin").error)); assert.equal(cell(frq, "frequency_mhz", "462.675 MHz").value, 462.675); assert.ok(cell(frq, "frequency_mhz", "462,675").error); assert.ok(cell(sta, "latitude", "111").error);
assert.equal(toText(col(sta, "latitude"), 0, ctx), "");

// pasted
assert.deepEqual(readCells('a\tb\r\n\tc "x"\n"two\nlines"\t"say ""hi"""\n'), [["a", "b"], ["", 'c "x"'], ["two\nlines", 'say "hi"']]);
assert.deepEqual(readFile("Call;Name\nTEST1;Sam, Lee\n;\n"), [["Call", "Name"], ["TEST1", "Sam, Lee"]]);
assert.deepEqual(headings(ops, ["Call Sign", "Name", "Shirt size", "E-Mail", ""]), ["callsign", "full_name", null, "email", null]);
assert.equal(headings(ops, ["TEST1", "Sam Lee", "555-0100"]), null); assert.equal(headings(ops, ["Shirt", "Shoes"]), null); assert.deepEqual(headings(asg, ["callsign", "position", "on", "off"]), ["operator_callsign", "station_name", "start_time", "end_time"]);
for (const t of TABLES) { assert.deepEqual(headings(t, t.columns.map((c) => c.label)), t.columns.map((c) => c.f), t.key); const row = Object.fromEntries(t.columns.map((c) => [c.f, 'a, "b"'])); assert.deepEqual(readFile(toCsv(t, [row]))[1], t.columns.map(() => 'a, "b"'), "a file that was downloaded can be loaded"); }

// what the server has, and what was edited
const rec = (id, x) => ({ id, callsign: id.toUpperCase(), full_name: "Name", certifications: [], latitude: 0, longitude: 0, ...x }), edit = (l, id, now) => l.map((r) => (r.id === id ? { ...r, now: { ...r.now, ...now } } : r)), get = (l, id) => l.find((r) => r.id === id);
let l = withServer(ops, [], [rec("a"), rec("b")], ctx);
assert.ok(l.length === 2 && l.every((r) => !isChanged(ops, r)));
l = edit(l, "a", { phone: "1" });
let s = withServer(ops, l, [rec("a", { phone: "2", email: "x@y" }), rec("b", { phone: "3" }), rec("c")], ctx);
assert.deepEqual([get(s, "a").theirs, get(s, "a").now.email, get(s, "a").now.phone, get(s, "b").now.phone, s.length], [{ phone: "2" }, "x@y", "1", "3", 3], "what others saved comes in; the same cell is asked about");
assert.ok(/Which one counts/.test(problems(ops, s, ctx).a.phone));
assert.ok(!isChanged(ops, get(withServer(ops, l, [rec("a", { phone: "1" })], ctx), "a")), "the same as what somebody else saved");
assert.deepEqual(withServer(ops, l, [rec("b")], ctx).map((r) => [r.id, !!r.lost]), [["a", true], ["b", false]], "deleted by somebody else: kept to look at when it was edited");
const made = { ...blank(ops, "newnewnewnewnew"), now: { callsign: "TEST7", full_name: "New" } };
assert.deepEqual(withServer(ops, [made], [rec("newnewnewnewnew", { callsign: "TEST7", full_name: "New", status: "Available" })], ctx).map((r) => [r.id, isChanged(ops, r)]), [["newnewnewnewnew", false]], "saved, and the answer was lost: not new anymore");

// what is wrong
s = [...withServer(ops, [], [rec("a"), rec("b")], ctx), { ...made, now: { callsign: "a", full_name: "" } }, blank(ops, "x")];
assert.deepEqual(Object.keys(problems(ops, s, ctx).newnewnewnewnew).sort(), ["callsign", "full_name"]); assert.deepEqual(Object.keys(problems(ops, s, ctx)), ["newnewnewnewnew"], "only what changed is looked at");
const shift = { ...blank(asg, "s"), now: { operator_callsign: "TEST1", station_name: "Casa Blanca", start_time: "2027-04-03 18:00", end_time: "2027-04-03 06:00" } };
assert.ok(problems(asg, [shift], ctx).s.end_time);

// what is sent
l = edit(withServer(sta, [], [{ id: "s1", name: "One", station_id: "01", latitude: 0, longitude: 0, position_source: "None", assets: [] }], ctx), "s1", { latitude: "33.1", longitude: "-111.2" });
assert.deepEqual(toSave(sta, l, [{ id: "s1", name: "One", latitude: 0, longitude: 0 }], ctx).rows, [{ key: "s1", id: "s1", set: { latitude: 33.1, longitude: -111.2, position_source: "Manual", waypoint_name: "" }, was: { latitude: 0, longitude: 0 } }], "coordinates without a source are a manual position");
l = edit(l, "s1", { latitude: "", longitude: "", position_source: "Waypoint", waypoint_name: "Overlook" });
assert.deepEqual(problems(sta, l, ctx), {}); const w = toSave(sta, l, [{ id: "s1" }], ctx).rows[0].set; assert.deepEqual([w.latitude, w.longitude, w.waypoint_name], [33.5, -111.5, "Overlook"]);
l = edit(l, "s1", { position_source: "None", waypoint_name: "", latitude: "33", longitude: "" }); assert.ok(problems(sta, l, ctx).s1.longitude);

// the same columns on the server
globalThis.__hooks = "";
const { FIELDS } = createRequire(import.meta.url)("../pb_hooks/lib/datatable.js");
for (const t of TABLES) assert.deepEqual([...FIELDS[t.key]].sort(), t.columns.map((c) => c.f).sort(), t.key);
console.log("data table: ALL PASSED");
