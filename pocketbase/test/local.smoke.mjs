// Net control works on the backup server while the main server is gone (pb_hooks/lib/backup.js), with three real servers:
// PB_URL the main one, PB_URL2 the one that is meant for net control, PB_URL3 a spare that follows it. All with the same PIN and superuser.
import http from "node:http";
import { call, fullEvent, sessions } from "./full-event.mjs";

let failed = 0;
const check = (ok, what, more) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : " " + JSON.stringify(more)?.slice(0, 700)}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = (c, id = "") => `/api/collections/${c}/records${id && "/" + id}`;

/** A link that can be down or slow. */
const link = async (to) => {
  const t = new URL(to), l = { down: false, slow: 0 };
  const s = http.createServer((q, a) => {
    if (l.down) return q.socket.destroy();
    setTimeout(() => { const up = http.request({ host: t.hostname, port: t.port, path: q.url, method: q.method, headers: { ...q.headers, host: t.host } }, (r) => { a.writeHead(r.statusCode, r.headers); r.pipe(a); }); up.on("error", () => a.socket.destroy()); q.pipe(up); }, q.url.startsWith("/api/ecs/backup/event?") ? l.slow : 0);
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return Object.assign(l, { url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() });
};
const server = async (base) => {
  const ask = async (m, p, t, b) => { const r = await fetch(base + p, { method: m, headers: { ...(b ? { "content-type": "application/json" } : {}), ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }), x = await r.text(); let j = null; try { j = JSON.parse(x); } catch { /* html */ } return { s: r.status, j, x }; };
  await ask("GET", "/api/ecs/public-events");
  const admin = (await ask("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
  const su = (await ask("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token;
  return { ask, admin, su, run: async (b = {}) => (await ask("POST", "/api/ecs/backup/run", admin, b)).j, key: async (name) => (await ask("POST", "/api/ecs/backup/key", admin, { name })).j.key };
};
const who = await sessions(), { ev } = await fullEvent(who), { admin } = who;
const A = await server(process.env.PB_URL), B = await server(process.env.PB_URL2), C = await server(process.env.PB_URL3);
const toMain = await link(process.env.PB_URL), toMainC = await link(process.env.PB_URL), toB = await link(process.env.PB_URL2);

// ---- one for net control, and a spare that follows it
const kB = await A.key("Net control"), kC = await A.key("Spare");
await call("PATCH", rows("events", ev.id), admin, { backup: true });
const evToken = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token;
const main = async () => (await A.ask("GET", "/api/ecs/backup/status", A.admin)).j.main, net = async () => (await call("GET", `/api/ecs/backup/net?eventId=${ev.id}`, evToken)).j;
const keyB = (await main()).keys.find((k) => k.name === "Net control").id;
await call("PATCH", rows("events", ev.id), evToken, { backup_primary: keyB }); check(!(await main()).events[0].primary, "the event's own sign-in does not choose the server for net control");
await call("PATCH", rows("events", ev.id), admin, { backup_primary: keyB });
await B.ask("POST", "/api/ecs/backup/source", B.admin, { on: true, url: toMain.url, key: kB, every: 5 });
const spareKey = await B.key("Spare");
const bad = await C.ask("POST", "/api/ecs/backup/source", C.admin, { on: true, url: toMainC.url, key: kC, every: 5, follow: { url: toMainC.url, key: spareKey } });
await C.ask("POST", "/api/ecs/backup/source", C.admin, { on: true, url: toMainC.url, key: kC, every: 5, follow: { url: toB.url, key: spareKey } });
check(bad.s === 400, "the server to follow is not the main server");
const of = (st) => st.copies.find((c) => c.id === ev.id);
let b = await B.run(), c = await C.run();
check(of(b).state === "ok" && of(c).state === "ok" && !c.round.near, "both have a copy", [b, c]);
const tB = (await B.ask("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token, tC = (await C.ask("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token;
const seen = async (S, t) => (await S.ask("GET", rows("events", ev.id), t)).j.copy;
check((await seen(B, tB)).mine && !(await seen(C, tC)).mine && (await seen(C, tC)).primary === "Net control", "each knows which one is meant for net control");
check((await net()).state === "", "the main server sees nothing odd", await net());

// ---- go local
const note = (S, t, text) => S.ask("POST", rows("operators"), t, { event_id: ev.id, callsign: text, full_name: "Made Up" }), ops = async (S) => (await S.ask("GET", rows("operators") + `?perPage=200&filter=(event_id='${ev.id}')`, S.admin)).j.items.map((o) => o.callsign);
const local = (S, t, more = {}) => S.ask("POST", "/api/ecs/backup/local", t, { eventId: ev.id, by: "test1", ...more });
check((await note(B, tB, "NOTYET")).s === 403, "before that nothing can be changed");
check((await local(C, tC)).s === 409 && (await local(A, evToken)).s === 400, "not on the spare just like that, and not on the main server");
const other = (await B.ask("POST", rows("events"), B.admin, { name: "Other", new_pin: "2222" })).j, tO = (await B.ask("POST", "/api/ecs/login", null, { mode: "event", eventId: other.id, pin: "2222" })).j.token;
check((await local(B, tO)).s === 403, "not with the sign-in of another event");
// a copy is on its way while somebody goes local
await note(A, admin, "MAIN1"); toMain.slow = 1500; const coming = B.run(); await wait(500);
const went = await local(B, tB); const w1 = await note(B, tB, "LOCAL1"); await coming; toMain.slow = 0;
check(went.s === 200 && w1.s === 200 && (await ops(B)).includes("LOCAL1") && !(await ops(B)).includes("MAIN1"), "a copy that was on its way does not overwrite what net control does", [went, w1, await ops(B)]);
check((await seen(B, tB)).local.by === "TEST1" && (await seen(B, tB)).state === "local", "and it stays open", await seen(B, tB));
await B.run(); await B.run(); check((await ops(B)).includes("LOCAL1") && (await note(B, tB, "LOCAL2")).s === 200, "the next rounds leave it alone too");
check((await B.ask("GET", rows("event_logs") + `?perPage=200&filter=(event_id='${ev.id}'%26%26content~'Working on the backup server')`, tB)).j.items.length === 1, "the log says so, once");
check((await local(B, tB)).s === 200 && (await seen(B, tB)).local.by === "TEST1", "pressed twice: nothing more happens");
check((await net()).state === "local" && (await net()).since, "stations on the main server are told", await net());
check((await call("PATCH", rows("events", ev.id), admin, { backup: false })).s === 400, "the switch on the main server cannot go off meanwhile");
check((await B.ask("POST", "/api/ecs/backup/source", B.admin, { on: false })).s === 400, "nor the backup server itself");
check((await B.ask("GET", "/api/ecs/backup/status", tB)).s === 403 && (await B.ask("POST", "/api/ecs/backup/drop", tB, { eventId: ev.id })).s === 403, "only an admin can drop the work");

// ---- without the main server
toMain.down = true; toMainC.down = true; b = await B.run();
check(b.round.problem && !b.round.up && (await seen(B, tB)).state === "local" && (await note(B, tB, "LOCAL3")).s === 200, "main server gone: work goes on", b.round);
c = await C.run(); check(of(c).state === "follow" && ["LOCAL1", "LOCAL2", "LOCAL3"].every((x) => c && true) && (await ops(C)).includes("LOCAL3"), "the spare has the work too", of(c));
check((await note(C, tC, "NO")).s === 403, "and can only be read");
toMain.down = false; b = await B.run(); check(b.round.up, "main server back: it is known since when"); const up = b.round.up; await wait(30); b = await B.run(); check(b.round.up === up, "and that stays as long as it answers");

// ---- the server of net control dies
toB.down = true; toMainC.down = false; c = await C.run();
check(of(c).state === "lost" && (await ops(C)).includes("LOCAL3") && !(await ops(C)).includes("MAIN1"), "gone: the spare keeps the work, and does not take the main server's copy", of(c));
toB.down = false; c = await C.run(); check(of(c).state === "follow", "back: it follows again"); toB.down = true; await C.run();
check((await local(C, tC)).s === 409 && (await local(C, tC, { take: true })).s === 200 && (await note(C, tC, "SPARE1")).s === 200 && (await ops(C)).includes("LOCAL3"), "taken over, with all the work", await ops(C));
const row = async (S) => (await S.ask("GET", rows("backup_copies") + `?filter=(event_id='${ev.id}')`, S.su)).j.items[0], rb = await row(B), rc = await row(C);
const base = async (S, id) => (await S.ask("GET", rows("backup_older", id), S.su)).j;
check(rb.base && rb.base === rc.base && (await base(B, rb.base)).data === (await base(C, rc.base)).data, "the spare knows what net control started from", [rb, rc]);
toB.down = false; c = await C.run(); check(of(c).state === "local" && (await ops(C)).includes("SPARE1"), "the old one is back: what is done on the spare stays");

// ---- back to copying, without the work
const dropped = (await C.ask("POST", "/api/ecs/backup/drop", C.admin, { eventId: ev.id })).j; check(of(dropped).state === "follow" && !(await ops(C)).includes("SPARE1"), "dropped: it follows again", of(dropped));
b = (await B.ask("POST", "/api/ecs/backup/drop", B.admin, { eventId: ev.id })).j;
check(of(b).state === "ok" && (await ops(B)).includes("MAIN1") && !(await ops(B)).includes("LOCAL1") && (await note(B, tB, "NO")).s === 403, "dropped: a copy again", of(b));
const kept = of(b).older.find((x) => x.kind === "work"), back = (await B.ask("GET", `/api/ecs/backup/older?id=${kept?.id}`, B.admin)).j;
check(back?.records?.operators.some((o) => o.callsign === "LOCAL3"), "the work can still be saved as an event file");
c = await C.run(); check(of(c).state === "ok" && (await ops(C)).includes("MAIN1"), "and the spare goes back to the main server", of(c));
await B.run(); check((await net()).state === "", "stations are not told anymore");
check((await local(B, tB)).s === 200 && (await B.ask("POST", "/api/ecs/backup/drop", B.admin, { eventId: ev.id })).s === 200, "and it can be done again");

// ---- net control's server is quiet
// (the time since is set back in the database: nobody waits for that in a test)
const ago = async (min) => { for (const k of ["seen", "heard"]) { const s = (await A.ask("GET", rows("backup_settings") + `?filter=(key='${k}:${keyB}')`, A.su)).j.items[0], t = new Date(Date.now() - min * 60000).toISOString(); await A.ask("PATCH", rows("backup_settings", s.id), A.su, { value: JSON.stringify(k === "heard" ? t : { ...JSON.parse(s.value), at: t }) }); } };
const servers = async (S, t) => (await S.ask("GET", `/api/ecs/backup/servers?eventId=${ev.id}`, t)).j;
let sv = await servers(A, evToken); check(sv.servers.length === 2 && sv.servers[0].primary && !sv.servers[0].quiet && sv.servers[0].copy && !JSON.stringify(sv).includes("http://"), "Station Connectivity: both backup servers, without addresses", sv);
sv = await servers(B, tB); check(sv.main.answers && sv.self.copy && sv.servers[0].name === "Spare" && !sv.servers[0].primary, "and on the backup server: the main one, itself, and the spare", sv);
check((await A.ask("GET", `/api/ecs/backup/servers?eventId=${ev.id}`)).s === 401 && (await B.ask("GET", `/api/ecs/backup/servers?eventId=${ev.id}`, tO)).s === 403, "only for who is on the event");
await B.ask("POST", "/api/ecs/backup/source", B.admin, { on: true, url: toMain.url, key: "", every: 5, address: "http://192.168.1.20:8091/", ask: 2, stable: 7 });
check((await net()).address[0] === "http://192.168.1.20:8091" && (await net()).ask === 2, "the main server knows where net control finds its server", await net());
check((await B.ask("POST", "/api/ecs/backup/source", B.admin, { on: true, url: toMain.url, key: "", every: 5, address: "javascript:alert(1)" })).s === 400, "only an address of a server");
await ago(3); check((await net()).state === "", "3 minutes: nothing yet"); await ago(5); check((await servers(A, evToken)).servers[0].quiet, "5 minutes: Station Connectivity shows it as gone");
check((await net()).state === "quiet", "the main server notices when net control's server is not heard from", await net());
await call("PATCH", rows("events", ev.id), admin, { status: "Completed" }); check((await net()).state === "", "but not when the event is over");

for (const [S, t] of [[B, ev.id], [C, ev.id], [B, other.id], [A, ev.id]]) await S.ask("DELETE", rows("events", t), S.admin);
for (const S of [B, C]) await S.ask("POST", "/api/ecs/backup/source", S.admin, { on: false });
for (const S of [A, B]) for (const k of (await S.ask("GET", "/api/ecs/backup/status", S.admin)).j.main?.keys || []) await S.ask("POST", "/api/ecs/backup/key", S.admin, { revoke: k.id });
[toMain, toMainC, toB].forEach((l) => l.close());
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
