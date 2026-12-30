#!/usr/bin/env node
// Who can read and change NCO tasks. Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = "/api/collections/nco_tasks/records";
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const make = async (name, pin) => (await call("POST", "/api/collections/events/records", admin, { name, new_pin: pin, status: "Active" })).j;
const a = await make("NCO test A", "71001"), b = await make("NCO test B", "71002");
const op = await login({ mode: "event", eventId: a.id, pin: "71001" }), other = await login({ mode: "event", eventId: b.id, pin: "71002" });
const t = await call("POST", R, op, { event_id: a.id, label: "Roll call", every_min: 60, offset_min: 15 });
check(t.s === 200, "an operator can add a task", t.j);
check((await call("PATCH", `${R}/${t.j.id}`, op, { done_slot: new Date().toISOString() })).s === 200, "and mark it done");
check((await call("GET", R, other)).j.items.length === 0 && (await call("PATCH", `${R}/${t.j.id}`, other, { label: "x" })).s === 404 && (await call("DELETE", `${R}/${t.j.id}`, other)).s === 404, "another event cannot see or change it");
check((await call("POST", R, other, { event_id: a.id, label: "x", every_min: 60 })).s === 400 && (await call("GET", R)).j.items.length === 0, "nor add one, and nothing without signing in");
check((await call("PATCH", `${R}/${t.j.id}`, admin, { event_id: b.id })).s === 404, "a task cannot move to another event");
check((await call("PATCH", `${R}/${t.j.id}`, op, { times: "25:00" })).s === 400 && (await call("PATCH", `${R}/${t.j.id}`, op, { every_min: 0, times: "06:00,18:00" })).s === 200, "times are checked");
check((await call("POST", "/api/collections/app_config/records", op, { key: "nco_tasks", value: "[]" })).s === 400, "the old shared list cannot be written by operators");
for (const e of [a, b]) await call("DELETE", `/api/collections/events/records/${e.id}`, admin);
check((await call("GET", `${R}/${t.j.id}`, admin)).s === 404, "deleting the event deletes its tasks");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
