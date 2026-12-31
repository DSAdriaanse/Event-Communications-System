#!/usr/bin/env node
// Editable lists (lib/lists.js). Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token, lists = async () => Object.fromEntries((await call("GET", "/api/ecs/site")).j.lists.map((l) => [l.key, l.items]));
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const ev = (await call("POST", R("events"), admin, { name: "Lists test", new_pin: "71005", status: "Active" })).j, op = await login({ mode: "event", eventId: ev.id, pin: "71005" });
const start = await lists(), as = (names) => names.map((n) => ({ name: n, was: n }));
const save = (key, items, t = admin) => call("POST", "/api/ecs/lists", t, { key, items });
const make = async (c, b) => (await call("POST", R(c), op, { event_id: ev.id, ...b })), get = async (c, id) => (await call("GET", R(c, id), op)).j;
check(Object.keys(start).length === 9 && start.role.includes("Aide Station Captain"), "the lists, with their defaults");
const o = (await make("operators", { callsign: "T1", full_name: "T", role: "Logistics" })).j, a = (await make("assignments", { operator_callsign: "T1", station_name: "S", role: "Logistics" })).j, b = (await make("assignments", { operator_callsign: "T2", station_name: "S", role: "Backup" })).j;
check(o.role === "Logistics" && o.status === "Available", "a role on an operator; status from the top of its list", o);
check((await make("operators", { callsign: "T3", full_name: "T", role: "Astronaut" })).s === 400, "a role that is not on the list is refused");
check((await save("role", as(start.role), op)).s === 403 && (await save("role", as(start.role), null)).s === 403, "only admins can change a list");
let r = await save("role", [{ name: "Runner Care", was: "" }, ...start.role.map((n) => ({ was: n, name: { Logistics: "Backup", Backup: "Logistics" }[n] || n }))]);
check(r.s === 200 && (await lists()).role[0] === "Runner Care", "added at the top", r.j);
check((await get("operators", o.id)).role === "Backup" && (await get("assignments", a.id)).role === "Backup" && (await get("assignments", b.id)).role === "Logistics", "two names trade places, in every record");
check((await make("assignments", { operator_callsign: "T4", station_name: "S" })).j.role === "Runner Care", "the first one is filled in on new records");
r = await save("role", as((await lists()).role.filter((n) => n !== "Backup")));
check(r.s === 200 && !(await lists()).role.includes("Backup") && (await call("PATCH", R("operators", o.id), op, { notes: "x", role: "Backup" })).s === 200, "a removed name stays on records that have it, and they can still be saved");
for (const [what, key, items] of [["a list that does not exist", "constructor", as(["x"])], ["an empty list", "role", []], ["a name twice", "role", as(["Net Control Operator", "A", "a"])], ["a name without text", "role", as(["Net Control Operator", " "])], ["HTML", "role", as(["Net Control Operator", "<b>x"])], ["a name ECS needs taken off", "role", as(["A"])], ["a name ECS needs changed", "station_status", [{ name: "Shut", was: "Closed" }, { name: "Standby", was: "Standby" }]]])
  check((await save(key, items)).s === 400, `refused: ${what}`);
check((await lists()).station_status.join() === start.station_status.join(), "and nothing changed");
check((await call("POST", R("app_config"), admin, { key: "lists", value: "{}" })).s === 400, "not around the back");
await save("request_type", as(["Medical", "Fuel"]));
check((await make("resource_requests", { type: "Fuel", item: "x", priority: "Routine", status: "Pending" })).s === 200 && (await make("resource_requests", { type: "SAG", item: "x" })).s === 400, "a new type works, one that is gone and unused does not");
await call("DELETE", R("events", ev.id), admin);
for (const k of ["role", "request_type"]) { const z = await save(k, as(start[k])); if (z.s !== 200) console.log(k, z); }
check(JSON.stringify(await lists()) === JSON.stringify(start), "back as it was", await lists());
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
