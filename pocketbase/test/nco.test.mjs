#!/usr/bin/env node
// When NCO tasks are due (app/src/lib/ncoTasks.js). No server needed.
import { isNetControl, lastSlot, nextSlot, scheduleText, slotDone, STANDARD, taskState } from "../../app/src/lib/ncoTasks.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const AZ = "America/Phoenix", DEN = "America/Denver";
const az = (s) => Date.parse(`2027-03-29T${s}:00-07:00`), show = (ms, h = -7) => new Date(ms + h * 3600e3).toISOString().slice(8, 16);
const two = { every_min: 120, offset_min: 15 }, day = { times: "18:00,06:00" }, quarter = { every_min: 15, offset_min: 5 };
is("every 2 hours at :15", [show(nextSlot(two, AZ, az("09:00"))), show(nextSlot(two, AZ, az("10:15"))), show(lastSlot(two, AZ, az("10:15")))], ["29T10:15", "29T12:15", "29T10:15"]);
is("over midnight", [show(nextSlot(two, AZ, az("23:00"))), show(lastSlot(day, AZ, az("02:00")))], ["30T00:15", "28T18:00"]);
is("set times", [show(nextSlot(day, AZ, az("05:59"))), show(nextSlot(day, AZ, az("06:00"))), show(nextSlot(day, AZ, az("19:00")))], ["29T06:00", "29T18:00", "30T06:00"]);
is("in words", [scheduleText(two), scheduleText(day), scheduleText(quarter), scheduleText({ every_min: 60, offset_min: 30 }), scheduleText({ times: "09:00" })], ["Every 2 hours, from 00:15", "At 06:00 and 18:00", "Every 15 minutes at :05, :20, :35, :50", "Every hour at :30", "At 09:00"]);
// clocks go forward in Denver on 2027-03-14 at 02:00, back on 2027-11-07 at 02:00
is("6 AM stays 6 AM when the clock changes", [new Date(nextSlot(day, DEN, Date.parse("2027-03-14T01:00:00-07:00"))).toISOString(), new Date(nextSlot(day, DEN, Date.parse("2027-11-07T00:30:00-06:00"))).toISOString()], ["2027-03-14T12:00:00.000Z", "2027-11-07T13:00:00.000Z"]);
let bad = 0; for (const from of ["2027-03-13T12:00:00Z", "2027-11-06T12:00:00Z"]) for (let t = Date.parse(from), i = 0; i < 300; i++) { const n = nextSlot(quarter, DEN, t); if (!(n > t) || n - t > 76 * 60e3 || lastSlot(quarter, DEN, n) !== n) bad++; t = n; }
is("always a next one, also around clock changes", bad, 0);
const ev = { timezone: AZ, start_datetime: "" }, hourly = { every_min: 60, offset_min: 0, since: new Date(az("09:30")).toISOString() };
const st = (h, x = {}, e = ev) => { const s = taskState({ ...hourly, ...x }, e, az(h)); return [show(s.due).slice(3), s.level]; };
is("5 minutes before, due, overdue", [st("09:54"), st("09:55"), st("10:00"), st("10:04"), st("10:05"), st("12:30")], [["10:00", "ok"], ["10:00", "soon"], ["10:00", "due"], ["10:00", "due"], ["10:00", "overdue"], ["10:00", "overdue"]]);
is("nothing before the event starts, but the start itself counts", [st("09:40", {}, { ...ev, start_datetime: new Date(az("12:00")).toISOString() })], [["12:00", "ok"]]);
const done = (h, x = {}) => show(slotDone({ ...hourly, ...x }, ev, az(h))).slice(3);
is("done covers what is open", [done("10:20"), done("12:30"), done("10:57")], ["10:00", "12:00", "11:00"]);
is("done early covers the next one", [done("09:50")], ["10:00"]);
is("and then the one after is next", st("09:56", { done_slot: new Date(az("10:00")).toISOString() }), ["11:00", "ok"]);
const as = [{ role: "Net Control Operator", status: "Scheduled", operator_callsign: "test1", start_time: new Date(az("08:00")).toISOString(), end_time: new Date(az("12:00")).toISOString() }, { role: "Liaison", status: "Active", operator_callsign: "TEST2" }, { role: "Net Control Operator", status: "Completed", operator_callsign: "TEST3" }];
is("who is net control", [["TEST1", "09:00"], ["TEST1", "13:00"], ["TEST2", "09:00"], ["TEST3", "09:00"], ["", "09:00"], ["test9", "09:00"]].map(([c, h]) => isNetControl(c, { net_control_callsign: "TEST9" }, as, az(h))), [true, false, false, false, false, true]);
const ops = [{ callsign: "TEST5", role: "Net Control Operator" }, { callsign: "TEST1", role: "Net Control Operator" }, { callsign: "TEST6", role: "Logistics" }];
is("role on the operator, but a shift decides when there is one", ["TEST5", "TEST1", "TEST6"].map((c) => isNetControl(c, {}, as, az("13:00"), ops)), [true, false, false]);
is("no net control callsign set: an empty one is nobody", isNetControl("", { net_control_callsign: "" }, [], az("09:00")), false);
is("standard tasks never fall together", (() => { const seen = {}; STANDARD.forEach((x) => { for (let t = az("00:00") - 1, n; (n = nextSlot(x, AZ, t)) < az("23:59"); t = n) seen[n] = (seen[n] || 0) + 1; }); return Math.max(...Object.values(seen)); })(), 1);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
