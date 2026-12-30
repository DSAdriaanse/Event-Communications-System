#!/usr/bin/env node
// Runner tracking against a running PocketBase. Same environment variables as races.smoke.mjs. Made-up data only.
const PB = (process.env.PB_URL || "http://127.0.0.1:8090").replace(/\/$/, "");
const call = async (method, p, tok, body) => {
  const r = await fetch(PB + p, { method, headers: { "content-type": "application/json", ...(tok ? { authorization: tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j };
};
let failed = 0;
const check = (ok, msg, got) => { console.log((ok ? "PASS " : "FAIL ") + msg + (ok || got === undefined ? "" : " " + JSON.stringify(got))); if (!ok) failed++; };
const rec = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
await call("GET", "/api/ecs/public-events");
const admin = (await call("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
const make = async (c, b) => { const r = await call("POST", rec(c), admin, b); if (r.s !== 200) throw new Error(`${c}: ${r.s} ${JSON.stringify(r.j)}`); return r.j; };
const ev = await make("events", { name: "Tracking test", new_pin: "8264", tracking: "InOut" }), other = await make("events", { name: "Other", new_pin: "5551" });
const op = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "8264" })).j.token;
const op2 = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: other.id, pin: "5551" })).j.token;
const [A, B, C] = await Promise.all(["A", "B", "C"].map((name) => make("aide_stations", { event_id: ev.id, name })));
const X = await make("aide_stations", { event_id: other.id, name: "X" });
const T0 = Date.now() - 20 * 3600e3, at = (h) => new Date(T0 + h * 3600e3).toISOString();
const race = await make("races", { event_id: ev.id, name: "Out and back", start_time: at(0) });
const setCourse = async (list) => (await call("POST", "/api/ecs/course", admin, { raceId: race.id, stops: list })).j.stops;
let stops = await setCourse([[A, 0], [B, 5], [C, 10], [B, 15], [A, 20]].map(([s, mile]) => ({ station_id: s.id, mile })));
const see = (b, tok = op) => call("POST", "/api/ecs/sighting", tok, { eventId: ev.id, ...b });
const runner = async (bib) => (await call("GET", rec("participants") + `?filter=${encodeURIComponent(`event_id="${ev.id}" && bib_number="${bib}"`)}`, admin)).j.items;
const sightings = async (bib) => (await call("GET", rec("participant_status_updates") + `?sort=timestamp&filter=${encodeURIComponent(`event_id="${ev.id}" && bib_number="${bib}"`)}`, admin)).j.items;

console.log("--- entering");
let r = await see({ bib: " 42 ", type: "In", stationId: B.id, at: at(2), callsign: "TEST1" });
check(r.s === 200 && r.j.isNew && r.j.visit.number === 1 && r.j.visit.of === 2 && r.j.visit.mile === 5, "a new bib is added and matched to visit 1 of 2", r.j);
let p = (await runner("42"))[0];
check(p.race_id === race.id && p.current_location_name === "B" && p.last_sighting_type === "In" && p.current_stop_id === stops[1].id && p.status === "Active", "with race, place and stop", p);
await see({ bib: "42", type: "Out", stationId: B.id, at: at(2.5) });
await see({ bib: "42", type: "In", stationId: C.id, at: at(4) });
r = await see({ bib: "42", type: "In", stationId: B.id, at: at(6) });
check(r.j.visit.number === 2 && r.j.visit.mile === 15, "coming back is visit 2", r.j);
check((await sightings("42"))[0].recorded_by === "TEST1", "the callsign is kept");

console.log("--- twice, late, and at the same moment");
const one = { bib: "7", type: "Seen", stationId: B.id, at: at(3), clientId: "abc123" };
const [r1, r2] = [await see(one), await see(one)];
check(r1.j.id === r2.j.id && r2.j.repeated === true && (await sightings("7")).length === 1, "the same entry sent twice is recorded once");
await see({ bib: "7", type: "Seen", stationId: C.id, at: at(5) });
r = await see({ bib: "7", type: "Seen", stationId: A.id, at: at(0.01) });
p = (await runner("7"))[0];
check(p.current_location_name === "C" && r.j.visit.mile === 0 && p.last_update_date.slice(0, 16) === at(5).slice(0, 16), "an entry that arrives late does not move the runner back", p);
await Promise.all(Array.from({ length: 12 }, (_, i) => see({ bib: "99", type: "Seen", stationId: B.id, at: at(3 + i / 100) })));
check((await runner("99")).length === 1 && (await sightings("99")).length === 12, "a new bib entered 12 times at once is one bib with 12 sightings", [(await runner("99")).length, (await sightings("99")).length]);
check((await call("POST", rec("participants"), op, { event_id: ev.id, bib_number: "99", runner_name: "Made Up" })).j.message?.includes("already"), "a bib cannot be added a second time");
check((await call("POST", rec("participants"), op2, { event_id: other.id, bib_number: "99", runner_name: "Made Up" })).s === 200, "another event can have the same number");

console.log("--- mistakes");
r = await see({ bib: "7", type: "Seen", stationId: A.id, at: at(5.01) });
check(r.j.flag === "too_soon", "ten miles in a minute is flagged", r.j);
check((await runner("7"))[0].current_stop_id === stops[2].id, "and does not move the runner along the course");
await call("DELETE", rec("participant_status_updates", r.j.id), op);
check((await runner("7"))[0].current_location_name === "C", "deleting it puts the runner back");
r = await see({ bib: "7", type: "DNF", stationId: C.id, at: at(6) });
check(r.j.status === "DNF", "dropped");
check((await see({ bib: "7", type: "Seen", stationId: B.id, at: at(9) })).j.status === "DNF", "a later sighting does not undo that");
await call("DELETE", rec("participant_status_updates", r.j.id), admin);
check((await runner("7"))[0].status === "Active", "deleting the DNF does");
r = await see({ bib: "7", type: "Completed", at: at(12) });
check(r.j.status === "Completed" && r.j.visit.mile === 20 && (await runner("7"))[0].current_location_name === "B", "finish without a station is the last stop", r.j);
const wrong = (await sightings("42")).find((u) => u.aide_station_id === C.id);
await call("PATCH", rec("participant_status_updates", wrong.id), op, { stop_id: stops[2].id, stop_fixed: true, timestamp: at(4.2) });
check((await runner("42"))[0].current_stop_id === stops[3].id, "choosing a visit by hand keeps the rest in order");
const dns = await make("participants", { event_id: ev.id, bib_number: "500", runner_name: "Made Up", status: "DNS" });
await see({ bib: "500", type: "Comment", comment: "asked at the start" });
check((await runner("500"))[0].status === "DNS", "a status set by hand is left alone");

console.log("--- the course changes");
stops = await setCourse([stops[0], stops[1], stops[2]].map((s) => ({ id: s.id, station_id: s.station_id, mile: s.mile })));
check((await runner("42"))[0].current_stop_id === stops[2].id && (await sightings("42")).pop().flag === "backwards", "sightings are matched again", (await runner("42"))[0]);
await call("PATCH", rec("participants", p.id), admin, { race_id: "" });
check((await runner("7"))[0].current_stop_id === "", "a bib taken out of the race has no stop");

console.log("--- pace, clock and checks");
const long = await make("races", { event_id: ev.id, name: "Long", start_time: at(0), baseline_mph: 3, check_min: 30 });
const far = (await call("POST", "/api/ecs/course", admin, { raceId: long.id, stops: [[A, 0], [B, 10], [C, 20]].map(([s, mile]) => ({ station_id: s.id, mile })) })).j.stops;
const w = await make("participants", { event_id: ev.id, bib_number: "300", runner_name: "Made Up", race_id: long.id });
const get = async () => (await call("GET", rec("participants", w.id), op)).j;
await see({ bib: "300", type: "In", stationId: B.id, at: at(4) });
let g = await get();
check(g.pace_mph === 2.5 && g.in_since.startsWith(at(4).slice(0, 16)) && g.clock_start === "", "in: pace is known, no clock runs", g);
await see({ bib: "300", type: "Out", stationId: B.id, at: at(6) });
g = await get();
check(g.pace_mph === 2.5 && g.clock_mile === 10 && g.clock_start.startsWith(at(6).slice(0, 16)) && g.in_since === "", "out: the clock runs from there", g);
const chk = (b, tok = op) => call("POST", "/api/ecs/check", tok, { eventId: ev.id, participantId: w.id, ...b });
check((await chk({ status: "Seems OK", comment: "waved", callsign: "TEST9", clientId: "chk1" })).s === 200 && (await chk({ status: "Seems OK", clientId: "chk1" })).j.repeated === true, "a check, sent twice");
g = await get();
const mins = (Date.parse(g.check_until) - Date.now()) / 60000;
check(g.check_status === "Seems OK" && g.check_by === "TEST9" && g.check_comment === "waved" && mins > 28 && mins <= 30, "seems OK lasts as long as the race says", g);
check(g.current_location_name === "B" && g.last_sighting_type === "Out" && g.status === "Active" && g.last_update_date.startsWith(at(6).slice(0, 16)), "a check is not a sighting", g);
const logs = (await call("GET", rec("event_logs") + `?filter=${encodeURIComponent(`event_id="${ev.id}" && type="system_event"`)}`, op)).j.items;
check(logs.length === 1 && /Bib 300 \(Made Up\): Seems OK until .*waved/.test(logs[0].content) && logs[0].from_callsign === "TEST9", "it is in the event log once", logs.map((l) => l.content));
await chk({ status: "No contact", mile: 14.5, at: at(8) }); g = await get();
check(g.clock_mile === 14.5 && g.clock_start.startsWith(at(8).slice(0, 16)), "seen near a mile: the clock runs from there", g);
await chk({ status: "Search started" }); await chk({ status: "Checking" });
await see({ bib: "300", type: "In", stationId: C.id }); g = await get();
check(g.check_status === "Search started" && g.current_stop_id === far[2].id, "a search stays open, also when they are seen", g);
await chk({ status: "Resolved" }); check((await get()).check_status === "", "until it is closed");
await chk({ status: "Checking" }); await see({ bib: "300", type: "Out", stationId: C.id });
check((await get()).check_status === "", "any other check ends with the next sighting");
await chk({ status: "Dropped", comment: "picked up" }); check((await get()).status === "DNF", "dropped is a DNF");
for (const [what, b, tok, s] of [["an unknown status", { status: "Fine" }, op, 400], ["resting without a time", { status: "Resting" }, op, 400], ["resting until yesterday", { status: "Resting", until: at(-30) }, op, 400], ["a bad mile", { status: "Checking", mile: "far" }, op, 400], ["another event's session", { status: "Checking" }, op2, 403]]) check((await chk(b, tok)).s === s, `refused: ${what}`);
check((await see({ bib: "300", type: "Check" })).s === 400, "refused: a check through the bib entry");
await call("PATCH", rec("events", ev.id), admin, { tracking: "Seen" });
await call("DELETE", rec("participants", w.id), admin); await call("DELETE", rec("races", long.id), admin);

console.log("--- entries that cannot be right");
const q = await make("races", { event_id: ev.id, name: "Quick", start_time: at(0), baseline_mph: 3 });
await call("POST", "/api/ecs/course", admin, { raceId: q.id, stops: [[A, 0, ""], [B, 50, at(1)], [C, 60, ""]].map(([s, mile, cutoff]) => ({ station_id: s.id, mile, cutoff })) });
await make("participants", { event_id: ev.id, bib_number: "400", runner_name: "Made Up", race_id: q.id });
const accept = (id, tok = op) => call("POST", "/api/ecs/accept-sighting", tok, { eventId: ev.id, id });
const e1 = (await see({ bib: "400", type: "In", stationId: B.id, at: at(1.5) })).j, e2 = (await see({ bib: "400", type: "Out", stationId: B.id, at: at(1.6) })).j;
let o = (await runner("400"))[0];
check(e1.flag === "too_soon" && o.odd_id === e2.id && o.odd_flag === "too_soon" && o.current_stop_id === "", "fifty miles in an hour and a half: questioned", o);
check((await accept(e2.id, op2)).s === 403 && (await accept("nosuchentry")).s === 404, "only by somebody of the event");
r = await accept(e2.id); o = (await runner("400"))[0];
check(r.j.flag === "" && r.j.visit.mile === 50 && o.odd_id === "" && o.clock_mile === 50 && (await sightings("400")).every((u) => !u.flag), "right after all: both entries are placed", [r.j, o]);
check(o.pace_mph === 0, "and that leg does not count for the pace", o.pace_mph);
check((await call("GET", rec("race_stops", o.missed_gates), op)).j.mile === 50, "they were there after closing time", o.missed_gates);
await make("aide_stations", { event_id: ev.id, name: "Elsewhere" }).then(async (z) => { const u = (await see({ bib: "400", type: "In", stationId: z.id })).j; check(u.flag === "off_course" && (await accept(u.id)).s === 400, "a station off the course cannot be accepted"); await call("DELETE", rec("participant_status_updates", u.id), op); await call("DELETE", rec("aide_stations", z.id), admin); });
check((await runner("400"))[0].odd_id === "", "deleting it settles it too");
await make("participants", { event_id: ev.id, bib_number: "401", runner_name: "Made Up", race_id: q.id }); await see({ bib: "401", type: "Seen", stationId: B.id, at: at(1.5) });
await call("PATCH", rec("races", q.id), admin, { fast_mph: 720 });
check((await runner("401"))[0].odd_flag === "" && (await runner("401"))[0].clock_mile === 50, "a race for superheroes: a faster limit takes the entry as it is");
await call("DELETE", rec("participants", (await runner("400"))[0].id), admin); await call("DELETE", rec("participants", (await runner("401"))[0].id), admin); await call("DELETE", rec("races", q.id), admin);

console.log("--- refused");
for (const [what, b, tok, s] of [["no bib", { bib: " ", type: "Seen" }, op, 400], ["an unknown type", { bib: "1", type: "Fast" }, op, 400], ["in without a station", { bib: "1", type: "In" }, op, 400], ["a station of another event", { bib: "1", type: "In", stationId: X.id }, op, 400], ["a time in the future", { bib: "1", type: "Seen", at: at(30) }, op, 400], ["a bad time", { bib: "1", type: "Seen", at: "soon" }, op, 400], ["another event's session", { bib: "1", type: "Seen" }, op2, 403], ["no session", { bib: "1", type: "Seen" }, null, 401]]) {
  const got = await see(b, tok); check(got.s === s, `${what}`, got);
}
check((await runner("1")).length === 0, "nothing was added by those");

console.log("--- export, import, deleting");
const exp = (await call("POST", "/api/functions/exportEventData", admin, { eventId: ev.id })).j;
const third = await make("events", { name: "Third" });
const imp = (await call("POST", "/api/functions/importEventData", admin, { eventId: third.id, data: exp })).j;
check(imp.success === true && imp.results.participants.created === 4, "an event with sightings can be exported and imported", imp);
check((await call("DELETE", rec("participants", dns.id), admin)).s === 204 && (await sightings("500")).length === 0, "deleting a bib deletes its sightings");
check((await call("DELETE", rec("races", race.id), admin)).s === 204 && (await runner("42"))[0].current_stop_id === "", "deleting the race keeps the bibs");
for (const id of [ev.id, other.id, third.id]) check((await call("DELETE", rec("events", id), admin)).s === 204, "deleting an event with sightings works");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
