#!/usr/bin/env node
// What was changed afterwards, requests in the log, and two people on one text (lib/changes.js). Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b, h) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}), ...h }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const ev = (await call("POST", R("events"), admin, { name: "Changes test", new_pin: "71003", status: "Active", discussion: "one" })).j;
const op = await login({ mode: "event", eventId: ev.id, pin: "71003" }), me = { "X-ECS-Callsign": "TEST1<b>" };
const log = (await call("POST", R("event_logs"), op, { event_id: ev.id, type: "note", content: "first" })).j;
const changes = async () => (await call("GET", `${R("changes")}?sort=at&filter=${encodeURIComponent(`event_id="${ev.id}"`)}`, admin)).j.items;
await call("PATCH", R("event_logs", log.id), op, { content: "second" }, me);
await call("PATCH", R("event_logs", log.id), op, { acknowledged: true, acknowledged_by: "TEST1" }, me);
check((await call("DELETE", R("event_logs", log.id), op)).s === 204, "an entry can still be deleted");
let c = await changes();
check(c.length === 2 && c[0].action === "update" && c[0].before.content === "first" && c[0].after.content === "second" && c[1].action === "delete" && c[1].before.content === "second", "an edit and a delete are kept with what it said", c);
check(c[0].by === "TEST1b" && c[1].by === "", "with the callsign of the device, if it has one", c.map((x) => x.by));
check((await call("GET", R("changes"), op)).j.items.length === 0 && (await call("GET", R("changes"))).j.items.length === 0, "only admins can read it");
check((await call("DELETE", R("changes", c[0].id), admin)).s === 403 && (await call("PATCH", R("changes", c[0].id), admin, { by: "x" })).s === 403 && (await call("POST", R("changes"), admin, { event_id: ev.id })).s === 403, "nobody can change it");
await call("POST", R("resource_requests"), op, { event_id: ev.id, type: "Water", item: "Ice", priority: "Emergency", status: "Pending", requested_by: "TEST1" });
const l = (await call("GET", `${R("event_logs")}?filter=${encodeURIComponent(`event_id="${ev.id}"`)}`, op)).j.items;
check(l.length === 1 && l[0].type === "system_event" && l[0].priority === "Emergency" && /Ice/.test(l[0].content) && l[0].from_callsign === "TEST1", "a new request is in the log, once", l);
check((await call("PATCH", R("events", ev.id), op, { discussion: "two", base_discussion: "one" })).s === 200, "a text saved from the latest version");
check((await call("PATCH", R("events", ev.id), op, { discussion: "three", base_discussion: "one" })).s === 409 && (await call("GET", R("events", ev.id), op)).j.discussion === "two", "from an older one it is refused");
await call("DELETE", R("events", ev.id), admin);
check((await changes()).length === 0, "deleting the event deletes its changes");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
