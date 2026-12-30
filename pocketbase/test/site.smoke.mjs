#!/usr/bin/env node
// Branding and sidebar for everybody (lib/branding.js, lib/settings.js). Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = "/api/collections/app_config/records";
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token, site = async () => (await call("GET", "/api/ecs/site")).j;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const ev = (await call("POST", "/api/collections/events/records", admin, { name: "Site test", new_pin: "71004", status: "Active" })).j, op = await login({ mode: "event", eventId: ev.id, pin: "71004" });
check((await site()).branding.short === "SWCRS" && (await site()).sidebar === null, "defaults, without signing in");
const b = { short: "T<b>", org: "Test Org", app: "Test System", app_short: "TS", logo: "data:image/png;base64,iVBORw0KGgo=" }, S = [{ key: "A", label: "A", items: ["Events"] }];
check((await call("POST", R, op, { key: "branding", value: JSON.stringify(b) })).s === 400, "operators cannot set it");
const rec = (await call("POST", R, admin, { key: "branding", value: JSON.stringify(b) })).j;
check((await site()).branding.org === "Test Org" && (await site()).branding.logo === b.logo, "admins can", await site());
check((await call("PATCH", `${R}/${rec.id}`, op, { value: "" })).s === 404, "operators cannot change it");
for (const [what, x] of [["a script as logo", { ...b, logo: "javascript:alert(1)" }], ["an SVG", { ...b, logo: "data:image/svg+xml;base64,AAAA" }], ["a huge logo", { ...b, logo: "data:image/png;base64," + "A".repeat(400001) }], ["a long name", { ...b, org: "x".repeat(81) }], ["a missing name", { short: "x" }]])
  check((await call("PATCH", `${R}/${rec.id}`, admin, { value: JSON.stringify(x) })).s === 400, `refused: ${what}`);
const sb = (await call("POST", R, admin, { key: "sidebar", value: JSON.stringify(S) })).j;
check((await site()).sidebar[0].label === "A", "sidebar sections");
check((await call("PATCH", `${R}/${sb.id}`, admin, { value: '[{"label":"","items":[]}]' })).s === 400 && (await call("PATCH", `${R}/${sb.id}`, admin, { value: "{}" })).s === 400, "refused: sections without a name");
check(!/admin_pin|aprs/.test(JSON.stringify(await site())), "nothing else is in it");
check((await call("POST", R, admin, { key: "admin_pin", value: "12" })).s === 400, "a short admin PIN is refused");
for (const x of [rec.id, sb.id]) await call("DELETE", `${R}/${x}`, admin);
await call("DELETE", `/api/collections/events/records/${ev.id}`, admin);
check((await site()).branding.short === "SWCRS", "back to the defaults");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
