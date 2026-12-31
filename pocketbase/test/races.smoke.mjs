#!/usr/bin/env node
// Races and courses against a running PocketBase. Same environment variables as orphans.smoke.mjs. Made-up data only.
const PB = (process.env.PB_URL || "http://127.0.0.1:8090").replace(/\/$/, "");
const call = async (method, p, tok, body) => {
  const r = await fetch(PB + p, { method, headers: { "content-type": "application/json", ...(tok ? { authorization: tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j };
};
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) failed++; };
const rec = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
await call("GET", "/api/ecs/public-events");
const admin = (await call("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
const make = async (c, b) => { const r = await call("POST", rec(c), admin, b); if (r.s !== 200) throw new Error(`${c}: ${r.s} ${JSON.stringify(r.j)}`); return r.j; };
const ev = await make("events", { name: "Races test", new_pin: "8264" }), other = await make("events", { name: "Other", new_pin: "5551" });
const op = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "8264" })).j.token;
const op2 = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: other.id, pin: "5551" })).j.token;
const A = await make("aide_stations", { event_id: ev.id, name: "A" }), B = await make("aide_stations", { event_id: ev.id, name: "B" }), X = await make("aide_stations", { event_id: other.id, name: "X" });
const race = await make("races", { event_id: ev.id, name: "Long", label: "LONG", color: "#f97316" }), far = await make("races", { event_id: other.id, name: "Far" });
const course = (stops, tok = admin, raceId = race.id) => call("POST", "/api/ecs/course", tok, { raceId, stops });
const stored = async (tok = admin) => (await call("GET", rec("race_stops") + `?sort=position&filter=${encodeURIComponent(`race_id="${race.id}"`)}`, tok)).j.items;
const S = (st, mile, cutoff = "") => ({ station_id: st.id, mile, cutoff });

console.log("--- courses");
let r = await course([S(A, 0), S(B, 5), S(A, 10, "2027-03-30T12:00:00Z"), S(B, 15)]);
check(r.s === 200 && r.j.stops.length === 4, "a course that visits stations twice is saved");
const before = await stored();
check(before.map((s) => s.mile).join() === "0,5,10,15" && before[2].cutoff.startsWith("2027-03-30T12:00"), "stored in order, with the cutoff");
r = await course([before[0], before[2], { ...S(B, 20) }]);
const after = await stored();
check(after.length === 3 && after[0].id === before[0].id && after[1].id === before[2].id && after.map((s) => s.position).join() === "1,2,3", "saving again keeps the ids of stops that stay and removes the rest");
for (const [what, stops] of [["a station of another event", [S(X, 0)]], ["miles that go back", [S(A, 5), S(B, 4)]], ["a missing mile", [{ station_id: A.id }]], ["a negative mile", [S(A, -1)]], ["a bad cutoff", [S(A, 0, "soon")]], ["something that is not a list", "x"], ["too many stops", Array.from({ length: 501 }, (_, i) => S(A, i))]]) {
  check((await course(stops)).s === 400, `refused: ${what}`);
}
check((await stored()).length === 3, "a refused course changes nothing");

console.log("--- who may do what");
check((await course([S(A, 0)], op2)).s === 403, "another event cannot change a course");
r = await course([after[0], after[1], S(B, 20)], op); check(r.s === 200 && r.j.stops.length === 3, "the event's own sign-in can: net control sets races up");
check((await course([S(A, 0)], null)).s === 401, "nor can visitors");
check((await call("POST", rec("race_stops"), admin, { event_id: ev.id, race_id: race.id, station_id: A.id, mile: 1 })).s === 403, "stops cannot be written one by one");
check((await call("POST", rec("races"), op2, { event_id: ev.id, name: "x" })).s === 400 && (await call("PATCH", rec("races", race.id), op2, { name: "x" })).s === 404 && (await call("DELETE", rec("races", race.id), op2)).s === 404, "another event cannot add, change or delete races here");
check((await call("PATCH", rec("races", race.id), op, { name: "Long" })).s === 200, "the event's own sign-in can change one");
check((await stored(op)).length === 3 && (await stored(op2)).length === 0, "operators read their own event's courses only");
check((await call("PATCH", rec("races", race.id), admin, { event_id: other.id })).s === 404, "a race cannot move to another event");

console.log("--- bibs");
const p = (await call("POST", rec("participants"), op, { event_id: ev.id, bib_number: "7", runner_name: "Made Up", race_id: race.id }));
check(p.s === 200 && p.j.race_id === race.id, "a bib can be put in a race");
check((await call("POST", rec("participants"), admin, { event_id: ev.id, bib_number: "8", runner_name: "Made Up", race_id: far.id })).s === 400, "but not in another event's race");
check((await call("PATCH", rec("participants", p.j.id), admin, { race_id: far.id })).s === 400, "nor be moved to one");
const exp = (await call("POST", "/api/functions/exportEventData", admin, { eventId: ev.id })).j;
const imp = await call("POST", "/api/functions/importEventData", admin, { eventId: other.id, data: exp });
check(imp.j.success === true && imp.j.results.participants.created === 1, "export and import of an event with races still works");

console.log("--- deleting");
check((await call("DELETE", rec("aide_stations", B.id), admin)).s === 204 && (await stored()).length === 2, "deleting a station takes its stops off the course");
check((await call("DELETE", rec("races", race.id), admin)).s === 204 && (await stored()).length === 0, "deleting a race deletes its course");
check((await call("GET", rec("participants", p.j.id), admin)).j.race_id === "", "its bibs stay, without a race");
const r2 = await make("races", { event_id: ev.id, name: "Again" }); await course([S(A, 0)], admin, r2.id);
check((await call("DELETE", rec("events", ev.id), admin)).s === 204 && (await call("GET", rec("races", r2.id), admin)).s === 404, "deleting the event deletes everything");
await call("DELETE", rec("events", other.id), admin);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
