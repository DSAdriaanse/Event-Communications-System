#!/usr/bin/env node
// Who may see what, against a running PocketBase. Same environment variables as orphans.smoke.mjs.
// Everything it creates is made up and is deleted at the end.
const PB = (process.env.PB_URL || "http://127.0.0.1:8090").replace(/\/$/, "");
const call = async (method, p, tok, body) => {
  const r = await fetch(PB + p, { method, headers: { "content-type": "application/json", ...(tok ? { authorization: tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j };
};
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) failed++; };
const rec = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
const login = (mode, pin, eventId) => call("POST", "/api/ecs/login", null, { mode, pin, eventId });

const su = (await call("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token;
const resetLimits = async () => { for (const x of (await call("GET", rec("ecs_login_attempts") + "?perPage=200", su)).j.items) await call("DELETE", rec("ecs_login_attempts", x.id), su); };
await resetLimits();
await call("GET", "/api/ecs/public-events");
const ADMIN = process.env.ECS_ADMIN_PIN;
const admin = (await login("admin", ADMIN)).j.token;
const mk = async (name, pin) => (await call("POST", rec("events"), admin, { name, new_pin: pin, status: "Active" })).j;
const a = await mk("Access test A", "8264"), b = await mk("Access test B", "5551");
await call("POST", rec("operators"), admin, { event_id: a.id, callsign: "TEST1", full_name: "Made Up", phone: "555-0100" });
const ta = (await login("event", "8264", a.id)).j.token, tb = (await login("event", "5551", b.id)).j.token;
{ // the collection that PocketBase makes by itself, which ECS does not use
  const made = await call("POST", rec("users"), null, { email: "made.up@example.invalid", password: "made-up-123", passwordConfirm: "made-up-123" });
  check(made.s === 404, `there is no collection "users" (${made.s})`);
}
check(!!admin && !!ta && !!tb, "admin and both event logins work");

console.log("--- PINs");
check(a.pin === "8264" && a.has_pin === true, "admin gets the PIN back after creating an event");
check((await call("GET", rec("events", a.id), admin)).j.pin === "8264", "admin can read it");
for (const [who, t] of [["another event", tb], ["its own operators", ta]]) {
  const r = (await call("GET", rec("events", a.id), t)).j;
  check(!("pin" in r) && !("report_key" in r) && r.has_pin === true, `${who}: no PIN or report key in the record, has_pin still there`);
}
for (const f of ['pin ~ "8%"', 'pin = "8264"', 'report_key != ""']) {
  const r = await call("GET", rec("events") + "?filter=" + encodeURIComponent(f), tb);
  check(r.s === 400 || !r.j.items?.length, `operators cannot filter on ${f.split(" ")[0]} (${r.s})`);
}
const sorted = async (d) => (await call("GET", rec("events") + `?sort=${d}pin`, tb));
check((await sorted("")).s === 400, "operators cannot sort on pin");
check((await call("PATCH", rec("events", a.id), ta, { new_pin: "1" })).s === 403, "an operator cannot change the PIN");
await call("PATCH", rec("events", a.id), ta, { pin: "1", report_key: "x" });
check((await login("event", "8264", a.id)).s === 200 && (await login("event", "1", a.id)).s === 401, "nor by sending the hidden fields");
check((await call("PATCH", rec("events", a.id), admin, { location: "X" })).s === 200 && (await login("event", "8264", a.id)).s === 200, "editing other fields keeps the PIN");

console.log("--- reports");
const url = (id, key) => `/api/functions/generatePrintableReport?eventId=${id}&reportType=3${key ? "&key=" + key : ""}`;
const keyA = (await call("GET", "/api/ecs/report-key?eventId=" + a.id, ta)).j.key;
check(keyA?.length === 32, "operators get their own event's report key");
check((await call("GET", "/api/ecs/report-key?eventId=" + a.id, tb)).s === 403, "but not another event's");
check((await call("GET", "/api/ecs/report-key?eventId=" + a.id)).s === 401, "and not without a login");
check((await call("GET", url(a.id))).s === 403, "report without a key is refused");
check((await call("GET", url(a.id, "x".repeat(32)))).s === 403, "report with a wrong key is refused");
check((await call("GET", url("nosuchevent0000", keyA))).s === 403, "unknown event gets the same answer");
const ok = await call("GET", url(a.id, keyA));
check(ok.s === 200 && String(ok.j).includes("555-0100"), "report with the key opens without a login");
check((await call("GET", url(a.id), ta)).s === 200 && (await call("GET", url(a.id), tb)).s === 403, "a session works for its own event only");
check((await call("POST", "/api/functions/generatePrintableReport", null, { eventId: a.id, reportType: 3 })).s === 403, "same by POST");
await call("PATCH", rec("events", a.id), admin, { new_pin: "9999" });
check((await call("GET", url(a.id, keyA))).s === 403, "changing the PIN cancels old report links");
check((await login("event", "8264", a.id)).s === 401 && (await login("event", "9999", a.id)).s === 200, "and the new PIN is the one that works");

console.log("--- attempt limits");
await resetLimits();
let checked = 0;
for (let i = 0; i < 40; i++) {
  if (i % 5 === 4) await login("event", "5551", b.id);
  if ((await login("admin", "wrong" + i)).s === 401) checked++;
}
check(checked === 10, `signing in to an event does not reset the admin limit (${checked} of 40 guesses checked)`);
check((await login("event", "5551", b.id)).s === 200, "a blocked admin login does not block event logins");
await resetLimits();
checked = 0; for (let i = 0; i < 15; i++) if ((await login("event", "wrong" + i, b.id)).s === 401) checked++;
check(checked === 10 && (await login("event", "5551", b.id)).s === 429, "event PIN: blocked after 10");
check((await login("event", "9999", a.id)).s === 200 && (await login("admin", ADMIN)).s === 200, "other PINs still work from that address");
await resetLimits();
for (const e of [a, b]) await call("DELETE", rec("events", e.id), admin);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
