// The backup server (pb_hooks/lib/backup.js), with two real servers and between them a link that breaks in every way.
// PB_URL: the main server. PB_URL2: the backup server, with the same PIN and superuser.
import http from "node:http";
import { call, fullEvent, sessions } from "./full-event.mjs";
import { readFile, toFile } from "../../app/src/lib/transfer.js";

let failed = 0;
const check = (ok, what, more) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : " " + JSON.stringify(more)?.slice(0, 600)}`); };
const B = process.env.PB_URL2;
const on = async (m, p, t, b, more = {}) => {
  const r = await fetch(B + p, { method: m, headers: { ...(b ? { "content-type": "application/json" } : {}), ...(t ? { authorization: t } : {}), ...more }, body: b ? JSON.stringify(b) : undefined });
  const x = await r.text(); let j = null; try { j = JSON.parse(x); } catch { /* html */ }
  return { s: r.status, j, x };
};
const rows = (c, id = "") => `/api/collections/${c}/records${id && "/" + id}`;

// the link: what goes through it, and how it is broken
let link = "", asked = [];
const main = new URL(process.env.PB_URL);
const proxy = http.createServer((q, a) => {
  asked.push(q.url);
  if (link === "down") return q.socket.destroy();
  if (link === "hotspot") { a.writeHead(200, { "content-type": "text/html" }); return a.end("<html>Sign in to the wifi</html>"); }
  const hit = (k) => link === k && q.url.startsWith("/api/ecs/backup/event?");
  const up = http.request({ host: main.hostname, port: main.port, path: q.url, method: q.method, headers: { ...q.headers, host: main.host, "accept-encoding": "identity" } }, (r) => {
    const all = []; r.on("data", (d) => all.push(d)); r.on("end", () => {
      let out = Buffer.concat(all);
      if (hit("changed")) out = Buffer.from(out.toString().replace("Everything Run", "Everything Ran"));
      if (hit("other")) out = Buffer.from(out.toString().replace('"bib_number"', '"bib_numbers"'));
      const cut = hit("cut") || (link === "cutfile" && q.url.startsWith("/api/ecs/backup/file")), shortened = link === "short" && q.url.startsWith("/api/ecs/backup/file");
      if (shortened) out = out.subarray(0, 4);
      a.writeHead(r.statusCode, { "content-type": r.headers["content-type"] || "application/json", "content-length": out.length });
      if (cut) { a.write(out.subarray(0, Math.floor(out.length / 2))); setTimeout(() => a.socket.destroy(), 30); } else a.end(out);
    });
  });
  up.on("error", () => a.socket.destroy());
  q.pipe(up);
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
const via = `http://127.0.0.1:${proxy.address().port}`;

const who = await sessions(), { admin, su } = who;
await on("GET", "/api/ecs/public-events");
const admin2 = (await on("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
const su2 = (await on("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token;
const { ev } = await fullEvent(who).then((x) => (x.ev ? x : { ev: x.event || x }));
const evToken = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token;

// ---- the key
check((await call("GET", "/api/ecs/backup/events")).s === 401 && (await call("GET", "/api/ecs/backup/status", evToken)).s === 403 && (await call("POST", "/api/ecs/backup/key", evToken, { name: "Pi" })).s === 403, "without a key nothing is given, and only an admin makes one");
const makeKey = (name) => call("POST", "/api/ecs/backup/key", admin, { name }), main1 = async () => (await call("GET", "/api/ecs/backup/status", admin)).j.main;
const key = (await makeKey("Net control")).j.key;
const withKey = (k) => fetch(`${process.env.PB_URL}/api/ecs/backup/event?id=${ev.id}`, { headers: { authorization: `Bearer ${k}` } });
check(key.length === 48 && !(await call("GET", "/api/ecs/backup/status", admin)).x.includes(key), "the key is shown once");
check((await withKey(key)).status === 403, "an event that is not switched on is not given");
await call("PATCH", rows("events", ev.id), evToken, { backup: true });
check((await withKey(key)).status === 403, "the event's own sign-in cannot switch it on");
await call("PATCH", rows("events", ev.id), admin, { backup: true });
check((await withKey(key)).status === 200 && (await withKey("x".repeat(48))).status === 401, "switched on by an admin: given with the key, and not with another");
for (const [m, p] of [["GET", rows("operators")], ["GET", `/api/ecs/export?eventId=${ev.id}`], ["DELETE", rows("events", ev.id)]]) {
  const r = await fetch(process.env.PB_URL + p, { method: m, headers: { authorization: `Bearer ${key}` } }), j = await r.json().catch(() => null);
  check(r.status >= 400 || j?.totalItems === 0, `the key opens nothing else: ${m} ${p.slice(0, 40)}`, r.status);
}

// ---- setting the backup server up
const source = (b) => on("POST", "/api/ecs/backup/source", admin2, { on: true, url: via, key, every: 5, ...b }), run = (b = {}) => on("POST", "/api/ecs/backup/run", admin2, b);
check((await source({ url: "http://ecs.example.org" })).s === 400 && (await source({ url: `${via}/x` })).s === 400 && (await source({ every: 0.2 })).s === 400, "no plain http over the internet, no odd address, no odd interval");
link = "hotspot"; let st = (await source({})).j; check(/not an ECS/.test(st.round.problem), "a hotspot's sign-in page is not an ECS", st.round);
link = ""; st = (await source({ key: "y".repeat(48) })).j; check(/does not accept this key/.test(st.round.problem), "a wrong key is named", st.round);
const exists = async () => (await on("GET", rows("events", ev.id), admin2)).s === 200;
for (const l of ["cut", "changed", "other", "cutfile", "short"]) { link = l; st = (await source({})).j; check(st.round.problem && !(await exists()), `first copy, link "${l}": nothing is kept`, [st.round, st.copies]); }
link = ""; st = (await run()).j;
const mine = () => st.copies.find((c) => c.id === ev.id);
check(!st.round.problem && mine()?.state === "ok" && mine().older.length === 1, "then it works", [st.round, st.copies]);

// ---- the same on both
const strip = (x) => JSON.stringify(x, (k, v) => (["exported_at", "report_key"].includes(k) ? undefined : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const exported = async (ask, t) => { const h = (await ask("GET", `/api/ecs/export?eventId=${ev.id}`, t)).j, r = {}; for (const c of h.collections) r[c] = (await ask("GET", `/api/ecs/export?eventId=${ev.id}&collection=${c}&after=`, t)).j.rows; return { ...h, records: r, lists: 0 }; };
const same = async (what) => { const [a, b] = [strip(await exported(call, admin)), strip(await exported(on, admin2))]; let i = 0; while (a[i] === b[i] && i < a.length) i++; check(a === b, what, [a.slice(i - 80, i + 80), b.slice(i - 80, i + 80)]); };
await same("every record, field and file is the same on both");
const token2 = (await on("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j?.token;
check(!!token2, "the event's PIN works on the backup server");
const keys = [(await call("GET", `/api/ecs/report-key?eventId=${ev.id}`, admin)).j.key, (await on("GET", `/api/ecs/report-key?eventId=${ev.id}`, admin2)).j.key];
check(keys[1] && keys[0] !== keys[1], "each has its own key for report links");
check(/Everything Run/.test((await on("GET", `/api/functions/generatePrintableReport?eventId=${ev.id}&reportType=ICS204&key=${keys[1]}`)).x), "reports print there", (await on("GET", `/api/functions/generatePrintableReport?eventId=${ev.id}&reportType=ICS204&key=${keys[1]}`)).x.slice(0, 300));

// ---- nobody changes a copy
const before = strip(await exported(on, admin2)), some = async (c) => (await on("GET", rows(c) + `?perPage=1&filter=(event_id='${ev.id}')`, su2)).j.items[0];
const station = await some("aide_stations"), bib = await some("participants"), race = await some("races"), request = await some("resource_requests"), update = await some("participant_status_updates");
const tries = [["PATCH", rows("events", ev.id), { name: "Mine" }], ["POST", rows("operators"), { event_id: ev.id, callsign: "TEST1" }], ["PATCH", rows("aide_stations", station.id), { name: "Mine" }], ["DELETE", rows("aide_stations", station.id)], ["DELETE", rows("participants", bib.id)],
  ["POST", "/api/ecs/sighting", { eventId: ev.id, bib: "42", type: "Seen", stationId: station.id, clientId: "c".repeat(32) }], ["POST", "/api/ecs/entry", { eventId: ev.id, kind: "note", clientId: "d".repeat(32), message: "x", data: { message: "x" } }],
  ["POST", "/api/ecs/course", { raceId: race.id, stops: [] }], ["POST", "/api/ecs/reconcile", { id: request.id, same: true }], ["POST", "/api/ecs/merge-bib", { eventId: ev.id, bib: bib.bib_number }], ["POST", "/api/ecs/check", { eventId: ev.id, participantId: bib.id, status: "DNF" }],
  ["POST", "/api/ecs/accept-sighting", { eventId: ev.id, id: update.id }], ["POST", "/api/ecs/station-here", { eventId: ev.id, stationId: station.id, callsign: "TEST1" }], ["POST", "/api/ecs/relay-prefix", { eventId: ev.id, stationId: station.id, device: "e".repeat(20) }], ["POST", "/api/ecs/ai-key", { eventId: ev.id, on: true }],
  ["POST", "/api/ecs/station-update", { eventId: ev.id, stationId: station.id, base: 0, state: {}, lines: ["x"] }], ["POST", "/api/ecs/relay-form", { eventId: ev.id, stationId: station.id, clientId: "f".repeat(32), code: "AA1", rows: [] }]];
for (const [t, name] of [[admin2, "admin"], [token2, "event"], [su2, "superuser"]]) for (const [m, p, b] of tries) await on(m, p, t, b);
const imp = (await on("POST", "/api/ecs/import/start", admin2, { eventId: ev.id })).j.importId;
const intoCopy = await on("POST", "/api/ecs/import/finish", admin2, { importId: imp, parts: 0, event: { id: ev.id, name: "Mine" }, replace: ev.id, counts: {} });
check(intoCopy.s === 403 && strip(await exported(on, admin2)) === before, "no page, route or sign-in changes a copy", intoCopy);
check(/copy from the main server/.test((await on("PATCH", rows("aide_stations", station.id), admin2, { name: "Mine" })).x), "and it says why");
const seen = (await on("GET", rows("events", ev.id), token2)).j.copy, notHere = (await call("GET", rows("events", ev.id), admin)).j.copy;
check(seen?.at && seen.state === "ok" && !notHere, "pages are told that it is a copy, on that server only", [seen, notHere]);
const own = (await on("POST", rows("events"), admin2, { name: "Practice", new_pin: "1111" })).j;
check((await on("POST", rows("operators"), admin2, { event_id: own.id, callsign: "TEST2", full_name: "Made Up" })).s === 200, "another event on the backup server can be worked in");

// ---- the next rounds
asked = []; await run(); check(asked.length === 3 && !asked.some((u) => u.includes("/file")), "nothing changed: three short questions", asked);
await call("PATCH", rows("aide_stations", station.id), admin, { name: 'Quote " \\ <b> \u2028 \ud83c\udfd4 O\'Neil\nline' });
await call("POST", "/api/ecs/sighting", admin, { eventId: ev.id, bib: "977", type: "Seen", stationId: station.id, clientId: "a1".repeat(16) });
await call("DELETE", rows("participants", bib.id), admin);
const good = strip(await exported(on, admin2));
for (const l of ["down", "cut", "changed", "other", "hotspot"]) { link = l; st = (await run()).j; check(strip(await exported(on, admin2)) === good && mine().state === "late" && mine().why && mine().at, `link "${l}": the old copy stays, with its time and a warning`, mine()); }
link = ""; asked = []; st = (await run()).j; check(mine().state === "ok" && mine().older.length === 2 && !asked.some((u) => u.includes("/file")), "then the new one, without fetching files again", [mine(), asked]);
await same("with odd characters, a new bib and a deleted one, the same again");
check((await on("PATCH", rows("aide_stations", station.id), admin2, { name: "x" })).s === 403, "and still only to read");
const seenThere = (await main1()).keys[0].seen; check(seenThere.copies[ev.id].at === mine().at && seenThere.copies[ev.id].state === "ok" && !seenThere.shared, "the main server knows which copy there is", seenThere);

// ---- more than one backup server
check((await makeKey("net control")).s === 400 && (await makeKey(" ")).s === 400, "every key has a name of its own");
const spare = (await makeKey("Spare")).j.key, report = (k, server, at) => fetch(`${process.env.PB_URL}/api/ecs/backup/done`, { method: "POST", headers: { authorization: `Bearer ${k}`, "content-type": "application/json" }, body: JSON.stringify({ server, every: 5, copies: [{ id: ev.id, at, state: "late", why: "Made-up trouble" }] }) });
check((await withKey(spare)).status === 200, "a second one gets the event with its own key");
await report(spare, "spare1", "2026-01-01T00:00:00.000Z"); let two = await main1();
check(two.keys.length === 2 && two.keys[0].seen.copies[ev.id].state === "ok" && two.keys[1].seen.copies[ev.id].why === "Made-up trouble", "trouble of one is not hidden by the other", two);
await report(spare, "spare1", ""); const quiet = !(await main1()).keys[1].seen.shared; await report(spare, "spare2", ""); check(quiet && (await main1()).keys[1].seen.shared, "two servers with the same key are noticed");
await call("POST", "/api/ecs/backup/key", admin, { revoke: two.keys[1].id }); two = await main1();
check((await withKey(spare)).status === 401 && (await withKey(key)).status === 200 && two.keys.length === 1, "one key taken back: the other goes on", two);

// ---- a changed PIN
await call("PATCH", rows("events", ev.id), admin, { new_pin: "5555" }); await run();
check((await on("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "5555" })).s === 200 && (await on("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).s === 401, "a changed PIN comes along");
check((await on("GET", rows("operators") + `?filter=(event_id='${ev.id}')`, token2)).j?.totalItems !== 0 ? false : true, "and who signed in with the old one is out");
check((await on("GET", `/api/ecs/report-key?eventId=${ev.id}`, admin2)).j.key !== keys[1], "old report links stop working too");

// ---- a mistake on the main server
for (const c of ["event_logs", "participants", "assignments", "resource_requests", "operators", "aide_stations", "frequencies", "nco_tasks", "bulletins", "races", "event_overlays"]) for (const r of (await call("GET", rows(c) + `?perPage=200&filter=(event_id='${ev.id}')`, su)).j.items) await call("DELETE", rows(c, r.id), admin);
const full = strip(await exported(on, admin2)); st = (await run()).j;
check(mine().state === "hold" && /went from/.test(mine().why) && strip(await exported(on, admin2)) === full, "much less than before waits for an admin", mine());
st = (await run()).j; check(mine().state === "hold", "also the next time");
st = (await run({ allow: ev.id })).j; check(mine().state === "ok" && mine().older.length >= 3, "until the admin takes it", mine()); await same("then it is the same");
const back = (await on("GET", `/api/ecs/backup/older?id=${mine().older[1].id}`, admin2)).j, file = readFile(JSON.stringify(toFile(back.head, back.records)));
check(!file.error && file.file.records.participants.length > 0 && file.file.records.event_documents[0].file.base64 === "AP8KUGVybWl0yMnK", "the copy from before can be saved as an event file, with its documents", file.error);
const putBack = async () => { const { importId } = (await call("POST", "/api/ecs/import/start", admin, { eventId: ev.id })).j, f = file.file, list = back.head.collections.flatMap((c) => f.records[c].map((r) => ({ c, r }))); await call("POST", "/api/ecs/import/part", admin, { importId, n: 0, data: JSON.stringify(list) }); return call("POST", "/api/ecs/import/finish", admin, { importId, parts: 1, event: f.event, lists: f.lists, replace: ev.id, counts: Object.fromEntries(back.head.collections.map((c) => [c, f.records[c].length])) }); };
const restored = await putBack(); check(restored.s === 200, "and imported on the main server, in place of the event", restored.x);
st = (await run()).j; check(mine().state === "ok", "which is copied again", mine()); await same("and the same");

// ---- an event that was here already
await on("DELETE", rows("events", ev.id), admin2); st = (await on("GET", "/api/ecs/backup/status", admin2)).j; check(!mine() && !(await exists()), "an admin can delete a copy, with its older ones");
await on("POST", rows("events"), su2, { id: ev.id, name: "Worked on here", status: "Active" }); await on("POST", rows("operators"), admin2, { event_id: ev.id, callsign: "TEST3", full_name: "Made Up" });
st = (await run()).j; check(mine().state === "hold" && (await on("GET", rows("events", ev.id), admin2)).j.name === "Worked on here", "an event that is not a copy is not replaced by itself", mine());
check((await on("POST", rows("operators"), admin2, { event_id: ev.id, callsign: "TEST4", full_name: "Made Up" })).s === 200, "and can be worked in meanwhile");
st = (await run({ allow: ev.id })).j; await same("until the admin says so");

// ---- off again
await call("PATCH", rows("events", ev.id), admin, { backup: false }); st = (await run()).j; check(mine().state === "off" && (await exists()) && (await on("PATCH", rows("events", ev.id), admin2, { location: "x" })).s === 403, "switched off: no more copies, the last one stays", mine());
await call("PATCH", rows("events", ev.id), admin, { backup: true }); st = (await run()).j; check(mine().state === "ok", "and on again");
await call("POST", "/api/ecs/backup/key", admin, { revoke: (await main1()).keys[0].id }); check((await main1()) === null && (await withKey(key)).status === 401, "a key that is taken back opens nothing");
st = (await run()).j; check(mine().state === "late" && /does not accept/.test(mine().why), "and the backup server says so", mine());
asked = []; await on("POST", "/api/ecs/backup/source", admin2, { on: false }); await run(); check(asked.length === 0, "turned off: it asks nothing");
await on("DELETE", rows("events", ev.id), admin2); await on("DELETE", rows("events", own.id), admin2); await call("DELETE", rows("events", ev.id), admin);
proxy.close();
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
