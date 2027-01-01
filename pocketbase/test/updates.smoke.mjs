#!/usr/bin/env node
// Updates for a station without internet: numbers, what each one starts from, and who may read them (lib/updates.js). Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const event = async (pin) => { const ev = (await call("POST", R("events"), admin, { name: `Updates ${pin}`, new_pin: pin, status: "Active" })).j; return { id: ev.id, t: await login({ mode: "event", eventId: ev.id, pin }) }; };
const A = await event("72021"), B = await event("72022");
const station = async (name) => (await call("POST", R("aide_stations"), A.t, { event_id: A.id, name })).j, st = await station("Casa Blanca"), fr = await station("Freeman");
const state = { due: { 42: 1 }, pos: null, MSG: [], GOT: [], REQ: [], CUT: [], ASG: [], FRQ: [] }, lines = [{ n: 1, text: "NEXT 42" }];
const make = (x, t = A.t) => call("POST", "/api/ecs/station-update", t, { eventId: A.id, stationId: st.id, base: 0, state, lines, callsign: "TEST1", ...x });
const list = async (t) => (await call("GET", `${R("station_updates")}?sort=number`, t)).j.items;

const n = [await make(), await make({ base: 1 }), await make({ stationId: fr.id }), await make({ base: 1 })].map((r) => r.j.number);
check(n.join() === "1,2,1,3", "numbers count for each station", n);
const mine = (await list(A.t)).filter((u) => u.station_id === st.id);
check(mine.map((u) => u.base).join() === "0,1,1" && mine[0].state.due[42] === 1 && mine[0].lines[0].text === "NEXT 42" && mine[0].by === "TEST1", "kept with what the station then knows", mine[0]);
check((await make({ base: 7 })).s === 400, "not from an update that was never made");
check([(await make({ lines: [] })).s, (await make({ lines: [{ n: 2, text: "x" }] })).s, (await make({ state: null })).s, (await make({ stationId: "x" })).s].every((s) => s === 400), "nothing in it, or not valid");
check((await make({}, B.t)).s >= 400 && (await make({}, null)).s >= 400 && (await list(B.t)).length === 0, "another event can not make or read them");
check((await call("POST", R("station_updates"), A.t, { event_id: A.id, station_id: st.id, number: 9 })).s >= 400, "only through this route");
const both = (await Promise.all(Array.from({ length: 8 }, () => make()))).map((r) => r.j.number);
check(new Set(both).size === 8, "eight at the same moment get eight numbers", both);
const logs = (await call("GET", `${R("event_logs")}?filter=${encodeURIComponent(`event_id="${A.id}" && content~"Station update"`)}`, A.t)).j.items;
check(logs.some((l) => l.content === "[Station update] Update 2 for Casa Blanca made, changes since 1." && l.type === "system_event"), "in the log", logs[0]);

const id = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
await call("POST", "/api/ecs/relay-form", A.t, { clientId: id(), eventId: A.id, stationId: st.id, readBy: "TEST1", sheet: "CB-A1", missing: [2, 5, "x", -1], have: 3, rows: [{ kind: "bib", id: id().slice(0, 15), at: new Date().toISOString(), bib: "42", type: "Seen" }] });
const f = (await call("GET", R("relay_forms"), A.t)).j.items[0];
check(f.missing === "2,5" && f.have === 3, "a form keeps which lines are missing, and which update the station had", f);
{ // who has a bulletin
  const bul = async (subject) => (await call("POST", R("bulletins"), A.t, { event_id: A.id, subject, message: "x" })).j.id, b = [await bul("One"), await bul("Two")];
  const acks = async () => (await call("GET", `${R("bulletin_acks")}?sort=at`, A.t)).j.items, at = (m) => new Date(Date.now() - m * 60e3).toISOString();
  const ack = (x, m = 5, t = A.t, c = id()) => call("POST", "/api/ecs/entry", t, { clientId: c, kind: "ack", eventId: A.id, callsign: "TEST1", at: at(m), data: { bulletinId: b[0], stationId: st.id, how: "device", ...x } });
  const again = id(), r = [await ack({}, 5, A.t, again), await ack({}, 5, A.t, again), await ack({ how: "voice" }, 3)];
  check(r.every((x) => x.s === 200) && (await acks()).length === 1 && (await acks())[0].how === "device", "an ACK counts once, also when it is sent again or said in another way", r.map((x) => x.j));
  await ack({ how: "voice" }, 9);
  check((await acks()).length === 1 && (await acks())[0].how === "voice", "the earliest one counts, whichever came first", await acks());
  check((await ack({ bulletinId: "x" })).s === 400 && (await ack({}, 1, B.t)).s >= 400 && (await call("POST", R("bulletin_acks"), A.t, { event_id: A.id, bulletin_id: b[1], station_id: st.id })).s >= 400, "not for another event, or past this route");
  const u = (await make({ stationId: fr.id, state: { ...state, bulletins: b } })).j.number, form = (have) => call("POST", "/api/ecs/relay-form", A.t, { clientId: id(), eventId: A.id, stationId: fr.id, readBy: "TEST2", sheet: `FR-A${have}`, have, rows: [{ kind: "bib", id: id().slice(0, 15), at: at(1), bib: String(900 + have), type: "Seen" }] });
  await form(u - 1); const before = (await acks()).length; await form(u); const t = (await acks()).filter((a) => a.station_id === fr.id);
  check(before === 1 && t.length === 2 && t.every((a) => a.how === "text" && a.by === "TEST2"), "a station that says it has an update has the bulletins in it", t);
  await call("DELETE", R("bulletin_acks", t[0].id), A.t); check((await acks()).length === 2, "pressed by mistake: taken away again");
}
await call("DELETE", R("aide_stations", st.id), admin);
check((await list(A.t)).every((u) => u.station_id === fr.id), "gone with the station");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
