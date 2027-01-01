#!/usr/bin/env node
// A bib that is seen further on, while the stations in between logged others but not that one: a typo must not take an overdue runner off
// the list (skipped in pb_hooks/lib/tracking.js). Made-up data only. Env: PB_URL, ECS_ADMIN_PIN
import { watchAll, withoutSkipped } from "../../app/src/lib/watch.js";
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`, H = 3600e3;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
await call("GET", "/api/ecs/public-events");
const t = (await call("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
const make = async (c, b) => { const r = await call("POST", R(c), t, b); if (r.s !== 200) throw new Error(`${c} ${r.s} ${JSON.stringify(r.j)}`); return r.j; };
const T0 = Date.now() - 40 * H, at = (h) => new Date(T0 + h * H).toISOString(), id = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const ev = await make("events", { name: "Skipped test", new_pin: "82641", tracking: "InOut" }), st = [];
for (let i = 0; i < 9; i++) st.push(await make("aide_stations", { event_id: ev.id, name: `S${i}`, station_id: `S${i}` }));
const race = await make("races", { event_id: ev.id, name: "Long", start_time: at(0), baseline_mph: 3, fast_mph: 12 });
await call("POST", "/api/ecs/course", t, { raceId: race.id, stops: st.map((s, i) => ({ station_id: s.id, mile: i * 9 })) });
const bib = (b) => make("participants", { event_id: ev.id, bib_number: b, runner_name: `Runner ${b}`, race_id: race.id, status: "Active" });
for (const b of ["1", "2", "3", "7", "8", "9"]) await bib(b);
const log = async (b, type, s, h) => (await call("POST", "/api/ecs/sighting", t, { clientId: id(), eventId: ev.id, bib: b, type, stationId: s === null ? "" : st[s].id, at: at(h), held: 5 * 60e3 })).j;
const all = async (c) => (await call("GET", `${R(c)}?perPage=500&filter=${encodeURIComponent(`event_id="${ev.id}"`)}`, t)).j.items;
const reports = async () => (await call("GET", `/api/ecs/station-reports?eventId=${ev.id}`, t)).j;
const level = async (b, h) => { const [p, stops, rep] = [await all("participants"), await all("race_stops"), await reports()]; return watchAll(withoutSkipped(p, rep.skipped), [race], stops, T0 + h * H).find((x) => x.p.bib_number === b); };

// 1 and 2 go all the way, 3 hours a leg. 7 leaves S2 and is never seen again
for (const b of ["1", "2"]) for (let i = 1; i < 8; i++) { await log(b, "In", i, i * 3.1); await log(b, "Out", i, i * 3.1 + 0.1); }
for (let i = 1; i < 3; i++) { await log("7", "In", i, i * 3.1); await log("7", "Out", i, i * 3.1 + 0.1); }
check((await level("7", 12)).w.level === "overdue", "a runner who stopped is overdue");

console.log("--- a typo further on");
const typo = await log("7", "In", 6, 18.7), x = await level("7", 19);
check(typo.flag === "skipped" && typo.missed.join() === "S3,S4,S5", "whoever types it is told at once", typo);
check(x.w.level === "overdue" && x.p.odd_flag === "skipped" && x.w.next.station_id === st[3].id && x.p.odd.place === "S6", "still overdue at the next station, and questioned", x.w.level);
check((await call("GET", `/api/ecs/reviews?eventId=${ev.id}`, t)).j.odd.some((o) => o.bib === "7" && o.missed.length === 3) && (await call("GET", `/api/ecs/reviews?eventId=${ev.id}&count=1`, t)).j.count === 1, "on Data Review too, and counted");
await call("DELETE", R("participant_status_updates", typo.id), t);
await log("7", "Completed", null, 26);
const f = await level("7", 27);
check(f?.w.level === "overdue" && f.p.status === "Active", "not finished either", f?.w.level);
const u7 = (await all("participant_status_updates")).filter((u) => u.bib_number === "7");
await call("DELETE", R("participant_status_updates", u7.find((u) => u.update_type === "Completed").id), t);
check(!(await reports()).skipped.length && (await level("7", 19)).w.level === "overdue", "the entry deleted: nothing left to ask");

console.log("--- it is right after all");
const ok = await log("7", "In", 6, 20);
await call("POST", "/api/ecs/accept-sighting", t, { eventId: ev.id, id: ok.id });
const y = await level("7", 21);
check(!(await reports()).skipped.length && y.w.level === "in" && y.w.at.station_id === st[6].id, "Entry is right: in at that station", y.w.level);

console.log("--- no reason to ask");
await log("8", "In", 1, 3); await log("8", "Out", 1, 3.2); const one = await log("8", "In", 3, 9);
check(!one.flag && !(await reports()).skipped.length, "one station that missed somebody", one);
for (const b of ["3", "9"]) await log(b, "Out", 1, 60 / 20);
const quiet = await log("9", "In", 5, 32);           // nobody else was logged anywhere around then
check(!quiet.flag && !(await reports()).skipped.length, "stations that logged nobody at the time do not count", quiet);
await log("3", "In", 6, 18.5); const before = (await reports()).skipped.length;
await log("3", "In", 4, 12.3); await log("3", "Out", 4, 12.5);
check(before === 1 && !(await reports()).skipped.length, "a late entry from a station in between settles it by itself", before);

console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
