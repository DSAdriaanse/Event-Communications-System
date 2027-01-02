#!/usr/bin/env node
// Who is told about what (lib/alerts.js), against a pretend Brevo that this script runs. Nothing leaves the computer.
// PocketBase also needs ECS_TEXTBELT_URL=http://127.0.0.1:18199/text.
// Env: PB_URL, ECS_ADMIN_PIN, PB_SUPERUSER_EMAIL, PB_SUPERUSER_PASSWORD. PocketBase started with ECS_BREVO_URL=http://127.0.0.1:18199
import { createServer } from "node:http";
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };

let got = [], status = 201;
const brevo = createServer((req, res) => { let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
  const b = JSON.parse(body); if (b.phone) { got.push({ sms: true, to: b.phone.slice(1), subject: "", text: b.message }); res.writeHead(200, { "content-type": "application/json" }); return res.end('{"success":true}'); }
  if (status === 201) got.push({ sms: req.url.includes("SMS"), to: b.recipient || b.to[0].email, subject: b.subject || "", text: b.content || b.htmlContent });
  res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(status === 201 ? {} : { message: "no" }));
}); });
await new Promise((r) => brevo.listen(18199, "127.0.0.1", r));

const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const su = (await call("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token;
/** Run the round that a cron job runs every minute, and say what arrived since the last time. */
const round = async () => { await call("POST", "/api/crons/ecs_alerts", su); await wait(700); const out = got; got = []; return out; };
const who = (list) => list.map((m) => `${m.sms ? "text" : "mail"} ${m.to}`).sort().join(", ");
await call("POST", "/api/ecs/notify", admin, { email: { service: "brevo" }, sms: { service: "brevo" }, services: { brevo: { key: "made-up" } } });

const ev = (await call("POST", R("events"), admin, { name: "Alerts test", new_pin: "73007", status: "Active" })).j, op = await login({ mode: "event", eventId: ev.id, pin: "73007" });
const person = async (n) => (await call("POST", R("operators"), op, { event_id: ev.id, callsign: `T${n}`, full_name: `Test ${n}`, email: `t${n}@example.org`, phone: `520 555 010${n}` })).j.id;
const [a, b, c] = [await person(1), await person(2), await person(3)];
const make = async (col, v, t = op) => (await call("POST", R(col), t, { event_id: ev.id, ...v })).j;
const request = (v) => make("resource_requests", { type: "Water", item: "Two jugs", priority: "Routine", status: "Pending", station_name: "Freeman", requested_by: "T9", ...v });
const message = (v) => make("event_logs", { type: "communication", content: "Made-up message", message_type: "General", priority: "Routine", from_callsign: "T9", from_station: "Freeman", ...v });

await request({}); await message({ message_type: "Medical", priority: "Emergency" });
check((await round()).length === 0, "nobody is on a list to begin with");

const notify = { lists: { medical: { all: false, who: { [a]: "et" } }, request: { all: false, who: { [b]: "e" } }, emergency: { all: false, who: { [c]: "t", [a]: "e" } } } };
check((await call("PATCH", R("events", ev.id), op, { notify })).s >= 400, "an operator cannot change the lists");
notify.site = "https://ecs.example.org";
check((await call("PATCH", R("events", ev.id), admin, { notify })).s === 200, "an admin can");

await message({});
check((await round()).length === 0, "an ordinary message goes to nobody");
await message({ message_type: "Medical", content: "Ankle at the creek <b>now</b>" });
let m = await round();
check(who(m) === "mail t1@example.org, text 15205550101", "a medical message: to the medical list, by e-mail and text", who(m));
check(m.every((x) => /Ankle at the creek/.test(x.text)) && m.some((x) => !x.sms && x.text.includes("&lt;b&gt;now") && /Medical message/.test(x.subject)), "with the whole message, and no HTML from it", m);
const linked = new RegExp(`https://ecs\\.example\\.org/Communications\\?event=${ev.id}&(amp;)?item=\\w{15}`);
check(m.every((x) => linked.test(x.text)) && m.some((x) => !x.sms && x.text.includes('<a href="https://ecs.example.org/')), "and a link to it", m.map((x) => x.text));
const r = await request({});
m = await round();
check(who(m) === "mail t2@example.org" && /Two jugs/.test(m[0].text) && /Freeman/.test(m[0].text), "a request: to the request list, once (its line in the log tells nobody)", m);
await call("PATCH", R("resource_requests", r.id), op, { status: "En Route" });
check((await round()).length === 0, "working on it sends nothing");
await call("PATCH", R("resource_requests", r.id), op, { priority: "Emergency" });
m = await round();
check(who(m) === "mail t1@example.org, text 15205550103", "made an emergency: only those who have not heard of it", who(m));
await request({ type: "Medical", item: "Medic" });
m = await round();
check(who(m) === "mail t1@example.org, mail t2@example.org, text 15205550101", "a medical request: both lists, each person once", who(m));

// words of one's own
await call("PATCH", R("events", ev.id), admin, { notify: { ...notify, text: { request: { subject: "NEED {type} at {station}", body: "Heads up.\n{message}\nTo: {to}" } } } });
await request({});
m = await round();
check(m.length === 1 && m[0].subject === "NEED Water request at Freeman" && /Heads up\.<br>Two jugs/.test(m[0].text) && !/To:/.test(m[0].text), "the admin's words; a line with nothing in it is left out", m);

// Textbelt refuses addresses in a text
await call("POST", "/api/ecs/notify", admin, { sms: { service: "textbelt" }, services: { textbelt: { key: "made-up" } } });
await call("PATCH", R("events", ev.id), admin, { notify: { ...notify, lists: { ...notify.lists, request: { all: false, who: { [b]: "t" } } } } });
await request({ notes: "see http://example.org/x" });
m = await round();
check(m.length === 1 && !/https?:|Open in ECS/.test(m[0].text) && /see \(link\)/.test(m[0].text), "a Textbelt text goes without addresses", m);
await call("POST", "/api/ecs/notify", admin, { sms: { service: "brevo" } });
await call("PATCH", R("events", ev.id), admin, { notify });

// roles: on the operator, or on a shift
await call("PATCH", R("operators", a), op, { role: "Logistics" });
const shift = (await make("assignments", { operator_callsign: "t2", station_name: "Freeman", role: "Liaison", status: "Scheduled" })).id;
const byRole = (roles, who = {}) => call("PATCH", R("events", ev.id), admin, { notify: { ...notify, lists: { request: { all: false, roles, who } } } });
await byRole({ Logistics: "e", Liaison: "e" }, { [a]: "t", [b]: "e" });
await request({ item: "By role" });
m = await round();
check(who(m) === "mail t1@example.org, mail t2@example.org, text 15205550101", "a role and a name: one e-mail each, and the text that was ticked", who(m));
await call("PATCH", R("assignments", shift), op, { status: "Cancelled" });
await byRole({ Liaison: "e" });
await request({ item: "Cancelled shift" });
check((await round()).length === 0, "a cancelled shift gives no role");
const rename = (from, to) => call("GET", "/api/ecs/site", admin).then(async () => {
  const names = ["Station Operator", "Net Control Operator", "Aide Station Captain", "Aide Station Volunteer", "Logistics", "Liaison", "Floater", "Backup"];
  return call("POST", "/api/ecs/lists", admin, { key: "role", items: names.map((n) => (n === from ? { name: to, was: from } : { name: n === to ? from : n, was: n === to ? from : n })) });
});
await byRole({ Logistics: "e" });
check((await rename("Logistics", "Supply")).s === 200, "a role is renamed");
check(Object.keys((await call("GET", R("events", ev.id), admin)).j.notify.lists.request.roles).join() === "Supply", "and the list follows");
await request({ item: "Renamed" });
m = await round();
check(who(m) === "mail t1@example.org", "and still reaches its holder", who(m));
await rename("Supply", "Logistics");
await call("PATCH", R("events", ev.id), admin, { notify });

// from a phone that was offline
const entry = (ago, n) => call("POST", "/api/ecs/entry", op, { kind: "request", clientId: `alert${n}`.padEnd(30, "x"), eventId: ev.id, at: new Date(Date.now() - ago).toISOString(), callsign: "T9", device: "devalerttest", data: { type: "Food", item: `Soup number ${n}`, priority: "Routine", station_name: "Casa Blanca" } });
await entry(10 * 60000, 1);
m = await round();
check(who(m) === "mail t2@example.org", "ten minutes late: still told", who(m));
await entry(3 * 3600000, 2);
check((await round()).length === 0, "three hours late: not");
const recent = async () => (await call("GET", `/api/ecs/alerts?eventId=${ev.id}`, admin)).j.recent;
check((await recent()).some((x) => x.status === "late") && (await call("GET", `/api/ecs/alerts?eventId=${ev.id}`, op)).s === 403, "and an admin can see that; an operator cannot");

// the service says no
status = 401;
await request({ item: "Ice" });
await round();
check((await recent()).some((x) => x.status === "waiting" && /Brevo/.test(x.error)), "a refused key: it waits", await recent());
status = 201;
m = await round();
check(m.length === 1 && /Ice/.test(m[0].text), "and goes out when the key works again", m);
status = 500;
await request({ item: "Cups" });
await round();
status = 201;
check((await round()).length === 0 && (await recent()).some((x) => x.status === "failed"), "an unclear failure is not tried again, so it cannot arrive twice");

// bulletins and forms
await call("PATCH", R("events", ev.id), admin, { notify: { lists: { bulletin: { all: false, who: { [b]: "e", [c]: "t" } }, reports: { all: false, who: { [c]: "e" } } }, text: { bulletin: { body: "From net control:\n{message}" } } } });
const mail = (form_type) => call("POST", "/api/functions/sendICSEmail", op, { event_id: ev.id, form_type, subject: "Storm", message: "<p>Take cover</p>", message_number: "4", bulletin_id: "bulletinalert01" });
let s = await mail("BULLETIN");
m = got; got = [];
check(s.j.sent === 1 && who(m) === "mail t2@example.org" && /From net control:[\s\S]*Take cover/.test(m[0].text), "a bulletin: e-mail to the list, at once, with the lead-in", m.map((x) => x.to));
m = await round();
check(who(m) === "text 15205550103" && m[0].text === "From net control:\nBULLETIN 4: Storm\nTake cover", "and the text", m);
await mail("BULLETIN");
got = [];
check((await round()).length === 0, "sent again: no second text");
s = await mail("ICS205A");
check(s.j.sent === 1 && got[0].to === "t3@example.org", "a form: to the list for reports", got.map((x) => x.to));

await call("POST", "/api/ecs/notify", admin, { email: { service: "server" }, sms: { service: "off" }, services: { brevo: { key: "" } } });
await call("DELETE", R("events", ev.id), admin);
brevo.close();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
