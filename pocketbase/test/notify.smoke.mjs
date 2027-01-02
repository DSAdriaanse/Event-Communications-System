#!/usr/bin/env node
// E-mail and text settings (lib/notify.js), against a pretend Brevo that this script runs. Nothing leaves the computer.
// Env: PB_URL, ECS_ADMIN_PIN. PocketBase must have been started with ECS_BREVO_URL=http://127.0.0.1:18199
// and ECS_TEXTBELT_URL=http://127.0.0.1:18199/text
import { createServer } from "node:http";
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c) => `/api/collections/${c}/records`, PORT = 18199;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };

const got = [];
let answer = () => [201, { messageId: 1 }];
const brevo = createServer((req, res) => { let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
  const m = { path: req.url, key: req.headers["api-key"], body: JSON.parse(body) }; got.push(m);
  const [status, json] = answer(m); res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json));
}); });
await new Promise((r) => brevo.listen(PORT, "127.0.0.1", r));

const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const ev = (await call("POST", R("events"), admin, { name: "Notify test", new_pin: "72006", status: "Active" })).j, op = await login({ mode: "event", eventId: ev.id, pin: "72006" });
const save = (b, t = admin) => call("POST", "/api/ecs/notify", t, b), test = (channel, to, t = admin) => call("POST", "/api/ecs/notify/test", t, { channel, to });
const KEY = "xkeysib-made-up-0000abcd";

for (const [what, t] of [["an operator", op], ["nobody signed in", null]]) {
  const a = await call("GET", "/api/ecs/notify", t), b = await save({ email: { service: "off" } }, t), c = await test("email", "a@example.org", t);
  check([a, b, c].every((x) => x.s === 401 || x.s === 403), `${what} can neither see, change nor test`, [a.s, b.s, c.s]);
}
let r = await call("GET", "/api/ecs/notify", admin);
check(r.s === 200 && r.j.email.service === "server" && r.j.sms.service === "off", "to begin with: SMTP as before, no texts", r.j);
check((await call("GET", R("notify_settings"), admin)).s === 403, "the settings are not a collection anybody can read");
r = await save({ email: { service: "brevo", fromName: "Made Up Club", fromAddress: "net@example.org" }, sms: { service: "brevo", sender: "+1 (888) 555-0100" }, services: { brevo: { key: KEY } } });
const key = (v) => v.services.find((s) => s.id === "brevo").fields[0];
check(r.s === 200 && key(r.j).set && key(r.j).hint === "abcd" && !JSON.stringify(r.j).includes(KEY), "saved; only the last four characters of the key come back", r.j);
check(r.j.sms.sender === "18885550100", "a sender number without its punctuation", r.j.sms);
for (const [what, body] of [["a service that does not exist", { email: { service: "constructor" } }], ["texts by SMTP", { sms: { service: "server" } }], ["an address that is none", { email: { fromAddress: "nobody" } }], ["a key with a space", { services: { brevo: { key: "a b" } } }], ["a long name as sender", { sms: { sender: "Twelve Letters" } }]])
  check((await save(body)).s === 400, `refused: ${what}`);
await save({ email: { fromName: "Made Up Club" } });
check(key((await call("GET", "/api/ecs/notify", admin)).j).set, "saving something else keeps the key");

r = await test("email", "you@example.org");
let m = got.at(-1);
check(r.s === 200 && m.path.endsWith("/smtp/email") && m.key === KEY && m.body.sender.email === "net@example.org" && m.body.to[0].email === "you@example.org" && m.body.htmlContent, "a test e-mail goes to Brevo", { r: r.j, m });
r = await test("sms", "(520) 555-0101");
m = got.at(-1);
check(r.s === 200 && m.path.endsWith("/transactionalSMS/send") && m.body.recipient === "15205550101" && m.body.sender === "18885550100" && m.body.type === "transactional", "a test text, with the country code", { r: r.j, m });
const n = got.length;
check((await test("sms", "call me")).s === 400 && got.length === n, "no number, nothing sent");

// Textbelt, texts only
const TB = "made-up-textbelt-key-wxyz";
check((await save({ email: { service: "textbelt" } })).s === 400, "refused: e-mail by Textbelt");
r = await save({ sms: { service: "textbelt" }, services: { textbelt: { key: TB } } });
check(r.s === 200 && r.j.services.find((s) => s.id === "textbelt").fields[0].hint === "wxyz" && !JSON.stringify(r.j).includes(TB) && key(r.j).hint === "abcd", "its key is kept beside the other one", r.j);
answer = () => [200, { success: true, textId: "1", quotaRemaining: 39 }];
r = await test("sms", "520 555 0101");
m = got.at(-1);
check(r.s === 200 && r.j.left === 39 && m.path === "/text" && m.body.phone === "+15205550101" && m.body.key === TB && m.body.message, "a test text, and how many are left", { r: r.j, m });
answer = () => [200, { success: false, quotaRemaining: 0, error: `Out of quota ${TB}` }];
r = await test("sms", "520 555 0101");
check(r.s === 400 && /Textbelt: Out of quota/.test(r.j.message) && !r.j.message.includes(TB), "Textbelt says no with 200: still a failure, without the key", r.j);
answer = () => [201, { messageId: 1 }];

// bulletins and forms go the same way
for (const i of [1, 2, 3]) await call("POST", R("operators"), op, { event_id: ev.id, callsign: `T${i}`, full_name: `Test ${i}`, email: `t${i}@example.org` });
await call("POST", R("operators"), op, { event_id: ev.id, callsign: "T4", full_name: "No address" });
const mail = (form_type) => call("POST", "/api/functions/sendICSEmail", op, { event_id: ev.id, form_type, subject: "Storm", message: "Made up" });
got.length = 0;
r = await mail("BULLETIN");
check(r.s === 200 && r.j.sent === 3 && got.length === 3 && got.every((x) => x.body.to.length === 1 && /Storm/.test(x.body.subject)), "a bulletin: one mail each to those with an address", r.j);
got.length = 0;
r = await mail("ICS205A");
check(r.s === 200 && r.j.sent === 3 && got.length === 3, "an ICS form too", r.j);
answer = (x) => (x.body.to[0].email.startsWith("t2") ? [400, { code: "invalid_parameter", message: "that address is not good" }] : [201, {}]);
r = await mail("BULLETIN");
check(r.j.sent === 2 && r.j.errors.length === 1 && r.j.errors[0].email === "t2@example.org" && /not good/.test(r.j.errors[0].error) && !r.j.error, "one refused: the others still go, and it says which", r.j);
answer = () => [401, { code: "unauthorized", message: `Key not found ${KEY}` }];
got.length = 0;
r = await mail("BULLETIN");
check(r.j.sent === 0 && got.length === 1 && r.j.errors.length === 3 && /Brevo/.test(r.j.error) && !JSON.stringify(r.j).includes(KEY), "a bad key: tried once, says why, without the key", { r: r.j, n: got.length });
r = await test("email", "you@example.org");
check(r.s === 400 && /Brevo: Key not found/.test(r.j.message) && !r.j.message.includes(KEY), "the test says why too", r.j);
answer = () => [201, {}];
await save({ services: { brevo: { key: "" } } });
got.length = 0;
r = await mail("BULLETIN");
check(r.j.sent === 0 && got.length === 0 && /API key is not entered/.test(r.j.error), "no key: nothing sent, and it says so", r.j);
await save({ email: { service: "off" } });
check(/turned off/.test((await mail("BULLETIN")).j.error), "e-mail turned off");

await save({ email: { service: "server", fromName: "", fromAddress: "" }, sms: { service: "off", sender: "" } });
await call("DELETE", `${R("events")}/${ev.id}`, admin);
brevo.close();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
