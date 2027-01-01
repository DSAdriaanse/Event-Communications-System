#!/usr/bin/env node
// The numbers of the event on the Dashboard (lib/stats.js). Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0, n = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token, t = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const event = async (pin) => { const ev = (await call("POST", R("events"), t, { name: `Stats ${pin}`, new_pin: pin, status: "Active", tracking: "InOut" })).j; return { id: ev.id, t: await login({ mode: "event", eventId: ev.id, pin }) }; };
const A = await event("73033"), B = await event("73034"), stats = async (x = A, token = A.t) => (await call("GET", `/api/ecs/event-stats?eventId=${x.id}`, token)), ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
let r = await stats();
check(r.s === 200 && r.j.participants.all === 0 && r.j.pace === 0 && r.j.miles === 0 && !r.j.front.length && r.j.stations.busiest === null, "an event without anything in it", r.j);
const add = async (c, b) => (await call("POST", R(c), t, { event_id: A.id, ...b })).j, st = [];
for (const name of ["Start", "Middle", "End"]) st.push(await add("aide_stations", { name })); await add("aide_stations", { name: "HQ", type: "Net Control" });
const race = await add("races", { name: "Hundred", label: "100", start_time: ago(10), baseline_mph: 4 });
await call("POST", "/api/ecs/course", t, { raceId: race.id, stops: st.map((s, i) => ({ station_id: s.id, mile: i * 10 })) });
for (const b of ["1", "2", "3", "4"]) { const p = await add("participants", { bib_number: b, race_id: race.id, runner_name: `Test ${b}` }); if (!p.id) console.log("not added", p); }
const see = (bib, type, i, h, callsign = "TEST1") => call("POST", "/api/ecs/sighting", A.t, { eventId: A.id, bib, type, stationId: st[i].id, at: ago(h), callsign, clientId: `stats${String(++n).padStart(20, "0")}` });
await see("1", "Out", 0, 9.9); await see("1", "In", 1, 7.4); await see("2", "Out", 0, 9.9); await see("2", "In", 1, 6.9, "test2"); await see("3", "In", 1, 4.9); await see("3", "DNF", 1, 4.5); await see("1", "Comment", 1, 1);
await add("event_logs", { type: "communication", content: "x", from_station: "Start" }); await add("event_logs", { type: "note", content: "x" });
for (const status of ["Fulfilled", "Cancelled", "Pending"]) await add("resource_requests", { type: "Water", item: status, status });
r = (await stats()).j;
check(r.participants.all === 4 && r.participants.course === 2 && r.participants.stopped === 1 && r.participants.finished === 0, "participants", r.participants);
check(r.entries.all === 6 && r.entries.hour === 0 && r.entries.people === 2, "times logged, without comments; callsigns in any case", r.entries);
check(r.miles === 30, "miles, also of who stopped", r.miles);
check(r.messages.all === 1 && r.messages.hour === 1 && r.requests.all === 3 && r.requests.done === 1 && r.requests.open === 1, "messages without notes, and requests", r);
check(r.stations.all === 3 && r.stations.reporting === 0 && r.stations.busiest.name === "Middle" && r.stations.busiest.n === 4, "stations, without net control", r.stations);
check(r.front.length === 1 && r.front[0].bib === "1" && r.front[0].mile === 10 && !r.front[0].finished, "at the same place, the first one there is out front", r.front);
check(r.pace > 2 && r.pace < 4.2, "the pace in the middle", r.pace);
await see("2", "Completed", 2, 0.5); await see("1", "Completed", 2, 0.2); r = (await stats()).j;
check(r.front[0].bib === "2" && r.front[0].finished && r.participants.finished === 2 && r.entries.hour === 2 && r.stations.reporting === 1, "the first to finish", r);
check(!/runner_name|Unknown/.test(JSON.stringify(r)), "no names");
check((await stats(A, B.t)).s >= 400 && (await stats(A, null)).s >= 400, "not for another event, or without signing in");
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
