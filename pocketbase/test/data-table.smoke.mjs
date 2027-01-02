#!/usr/bin/env node
// Saving a table of the Event Data Editor (lib/datatable.js): all or nothing, never twice, and not over somebody else's work. Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0, n = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token, t = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const event = async (pin) => { const ev = (await call("POST", R("events"), t, { name: `Table ${pin}`, new_pin: pin, status: "Active" })).j; return { id: ev.id, t: await login({ mode: "event", eventId: ev.id, pin }) }; };
const A = await event("74041"), B = await event("74042"), key = () => `k${String(++n).padStart(4, "0")}${Math.random().toString(36).slice(2).padEnd(10, "x").slice(0, 10)}`;
const save = (table, rows, gone = [], x = A, token = A.t) => call("POST", "/api/ecs/data-table", token, { eventId: x.id, table, rows, gone }), list = async (c) => (await call("GET", `${R(c)}?perPage=500&sort=created_date&filter=${encodeURIComponent(`event_id="${A.id}"`)}`, A.t)).j.items;
const add = (set) => ({ key: key(), id: "", set, was: {} }), change = (rec, set, was) => ({ key: rec.id, id: rec.id, set, was: was || Object.fromEntries(Object.keys(set).map((f) => [f, rec[f]])) });

const first = ["TEST1", "TEST2", "TEST3"].map((callsign) => add({ callsign, full_name: `Name ${callsign}`, certifications: ["ICS-100"] }));
let r = await save("operators", first), ops = await list("operators");
check(r.s === 200 && r.j.added === 3 && ops.length === 3 && ops[0].status && ops[0].event_id === A.id && ops[0].created_by, "three new ones at once, with what is filled in by itself", [r, ops[0]]);
r = await save("operators", first); check(r.s === 200 && r.j.added === 0 && (await list("operators")).length === 3, "sent again after a lost answer: nothing is there twice", r);
r = await save("aide_stations", [add({ name: "Casa Blanca", station_id: "01" }), add({ name: "Freeman", station_id: "02" })]); let st = await list("aide_stations"); check(st.map((s) => s.sort_order).sort().join() === "0,1", "new positions go at the end of the list", st.map((s) => s.sort_order));
r = await save("assignments", [add({ operator_callsign: "TEST1", station_name: "Casa Blanca" }), add({ operator_callsign: "TEST2", station_name: "Freeman" })]);
check(r.j.added === 2 && (await list("assignments")).every((a) => a.status === "Scheduled" && a.role), "assignments", r);

const by = (l, f, v) => l.find((x) => x[f] === v), o1 = by(ops, "callsign", "TEST1"), o2 = by(ops, "callsign", "TEST2"), o3 = by(ops, "callsign", "TEST3");
r = await save("operators", [change(o1, { callsign: "TEST2" }), change(o2, { callsign: "TEST1" })]); let as = await list("assignments");
check(r.j.changed === 2 && r.j.renamed === 2 && by(as, "station_name", "Casa Blanca").operator_callsign === "TEST2" && by(as, "station_name", "Freeman").operator_callsign === "TEST1", "two callsigns swapped: the assignments go along", [r.j, as.map((a) => [a.operator_callsign, a.station_name])]);
r = await save("aide_stations", [change(by(st, "name", "Freeman"), { name: "Freeman Road" })]); check(r.j.renamed === 1 && by(await list("assignments"), "station_name", "Freeman Road"), "and with a position that got another name", r.j);

await call("PATCH", R("operators", o3.id), A.t, { phone: "555-0100", email: "a@example.org" });
r = await save("operators", [change(o3, { phone: "555-0199" }), add({ callsign: "TEST8", full_name: "Eight" })]); ops = await list("operators");
check(r.s === 409 && r.j.conflicts.length === 1 && r.j.conflicts[0].field === "phone" && ops.length === 3 && by(ops, "id", o3.id).phone === "555-0100", "somebody else changed that cell: nothing is saved, and it says which one", r);
r = await save("operators", [change(o3, { notes: "x" })]); check(r.s === 200 && by(await list("operators"), "id", o3.id).email === "a@example.org", "another cell of the same row: both stay", r);
r = await save("operators", [change(o3, { phone: "555-0100" })]); check(r.s === 200, "the same as somebody else saved is no conflict", r);
r = await save("operators", [add({ callsign: "TEST9", full_name: "Nine" }), add({ callsign: "TEST10", full_name: "" })]); check(r.s === 400 && /TEST10/.test(r.j.message) && (await list("operators")).length === 3, "one row is wrong: nothing is saved, and it names the row", r);
r = await save("operators", [add({ callsign: "TEST9", full_name: "Nine", role: "Juggler" })]); check(r.s === 400, "not in the list", r);

await call("PATCH", R("operators", o1.id), A.t, { latitude: 33.1, longitude: -111.1 });
const was = by(ops, "id", o1.id); r = await save("operators", [], [{ key: o1.id, id: o1.id, was: { ...was } }]); check(r.s === 200 && r.j.deleted === 1, "deleted, also when APRS moved it since", r);
r = await save("operators", [], [{ key: o1.id, id: o1.id, was }]); check(r.s === 200 && r.j.deleted === 0, "deleted already");
r = await save("operators", [], [{ key: o3.id, id: o3.id, was: { ...o3 } }]); check(r.s === 409 && by(await list("operators"), "id", o3.id), "not deleted when somebody else changed it", r);

{ // the same on the pages of Personnel and Positions
  const E = { event_id: A.id }, make = async (c, b) => (await call("POST", R(c), A.t, { ...E, ...b })).j, op = await make("operators", { callsign: "REN1", full_name: "Ren" }), po = await make("aide_stations", { name: "Old Name", station_id: "77" }), as1 = await make("assignments", { operator_callsign: "ren1", station_name: "Old Name" }), other = await make("assignments", { operator_callsign: "REN10", station_name: "Old Name Two" });
  const look = async (x) => { const a = (await call("GET", R("assignments", x.id), A.t)).j; return `${a.operator_callsign}|${a.station_name}`; };
  let x = await call("PATCH", R("operators", op.id), A.t, { callsign: "REN2", phone: "1" }); const y = await call("PATCH", R("aide_stations", po.id), A.t, { name: "New Name" });
  check(x.s === 200 && x.j.callsign === "REN2" && x.j.phone === "1" && y.s === 200 && await look(as1) === "REN2|New Name" && await look(other) === "REN10|Old Name Two", "renamed on its own page: its assignments go along, others do not", [x.j, y.j, await look(as1), await look(other)]);
  x = await call("PATCH", R("operators", op.id), A.t, { callsign: "REN3", status: "Nonsense" }); check(x.s === 400 && await look(as1) === "REN2|New Name", "a change that is refused changes no assignment", [x, await look(as1)]);
  const twin = await make("operators", { callsign: "REN2", full_name: "Twin" }); await call("PATCH", R("operators", twin.id), A.t, { callsign: "REN4" }); check(await look(as1) === "REN2|New Name", "two with the same callsign: the assignment stays with the one who keeps it", await look(as1));
  x = await call("PATCH", R("operators", op.id), A.t, { notes: "n" }); check(x.s === 200 && await look(as1) === "REN2|New Name", "nothing else moves it");
  const ask = (status) => make("resource_requests", { type: "Water", item: status, priority: "Routine", status, station_name: "New Name" }), open = await ask("En Route"), done = await ask("Fulfilled");
  const where = async (q) => (await call("GET", R("resource_requests", q.id), A.t)).j.station_name, control = async () => (await call("GET", R("events", A.id), t)).j.net_control_callsign;
  await call("PATCH", R("events", A.id), t, { net_control_callsign: "ren9" }); const nc = await make("operators", { callsign: "REN9", full_name: "Net" });
  await call("PATCH", R("aide_stations", po.id), A.t, { name: "Newer Name" });
  check(await where(open) === "Newer Name" && await where(done) === "New Name", "a position's open requests go along, finished ones keep the name", [await where(open), await where(done)]);
  x = await call("PATCH", R("operators", nc.id), A.t, { callsign: "REN8" });
  check(x.s === 200 && await control() === "REN8", "and the event's net control callsign", [x, await control()]);
}
check((await save("operators", [add({ callsign: "X", full_name: "X" })], [], A, B.t)).s >= 400 && (await save("operators", [add({ callsign: "X", full_name: "X" })], [], A, null)).s >= 400, "not for another event, or without signing in");
r = await save("operators", [change(o3, { notes: "stolen" }, {})], [], B, B.t); check(r.s === 409 && by(await list("operators"), "id", o3.id).notes === "x", "and not a record of another event", r);
check((await save("events", [change({ id: A.id }, { name: "x" }, {})])).s === 400 && (await save("operators", [change(o3, { event_id: B.id }, {})])).s === 400 && (await save("operators", [])).s === 400, "only these tables and columns");
const many = Array.from({ length: 300 }, (_, i) => add({ callsign: `MANY${i}`, full_name: `Name ${i}` })), at = Date.now(); r = await save("operators", many); check(r.j.added === 300, `300 at once (${Date.now() - at} ms)`, r);
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
