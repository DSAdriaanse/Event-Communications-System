// Net control's work on the backup server comes back to the main server (pb_hooks/lib/merge.js, lib/backup.js), with two real servers.
// Stations may send what is on their devices before that, after it, or half before and half after. The event must be the same each time.
// PB_URL: the main server, PB_URL2: the backup server, with the same PIN and superuser.
import http from "node:http";
import { call, fullEvent, sessions } from "./full-event.mjs";

let failed = 0;
const check = (ok, what, more) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : " " + JSON.stringify(more)?.slice(0, 900)}`); return ok; };
const rows = (c, id = "") => `/api/collections/${c}/records${id && "/" + id}`;
const B = process.env.PB_URL2;
const on = async (m, p, t, b) => { const r = await fetch(B + p, { method: m, headers: { ...(b ? { "content-type": "application/json" } : {}), ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }), x = await r.text(); let j = null; try { j = JSON.parse(x); } catch { /* html */ } return { s: r.status, j, x }; };
const must = async (p) => { const r = await p; if (r.s >= 400) throw new Error(`${r.s} ${r.x.slice(0, 400)}`); return r.j; };

// the link between them. "lost": the main server gets it, and the answer does not come back. "cut": it does not get there. only: for which path
const link = { mode: "", only: "/work" }, main = new URL(process.env.PB_URL);
const proxy = http.createServer((q, a) => {
  const hit = q.url.includes(link.only);
  if (link.mode === "down" || (link.mode === "cut" && hit)) return q.socket.destroy();
  const up = http.request({ host: main.hostname, port: main.port, path: q.url, method: q.method, headers: { ...q.headers, host: main.host } }, (r) => { if (link.mode === "lost" && hit) { r.resume(); r.on("end", () => { link.mode = link.then || ""; a.socket.destroy(); }); return; } a.writeHead(r.statusCode, r.headers); r.pipe(a); });
  up.on("error", () => a.socket.destroy()); q.pipe(up);
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));

const who = await sessions(), { admin } = who;
await on("GET", "/api/ecs/public-events");
const admin2 = (await on("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
const key = (await call("POST", "/api/ecs/backup/key", admin, { name: "Net control" })).j.key;
await must(on("POST", "/api/ecs/backup/source", admin2, { on: true, url: `http://127.0.0.1:${proxy.address().port}`, key, every: 60 }));
const run = async () => (await on("POST", "/api/ecs/backup/run", admin2, {})).j;
const list = async (ask, t, c, ev) => (await ask("GET", rows(c) + `?perPage=500&filter=(event_id='${ev}')`, t)).j.items;
let n = 0; const id = () => `t${String(++n).padStart(5, "0")}${Math.random().toString(36).slice(2, 12).padEnd(10, "x")}`.slice(0, 15);

/** An event with a copy on the backup server, and net control working there. */
async function start() {
  const { ev, st } = await fullEvent(who), t0 = Date.now() - 3 * 3600000, at = (min) => new Date(Math.floor(t0 / 60000) * 60000 + min * 60000).toISOString();
  const s = { ev: ev.id, at, st };
  for (let b = 100; b < 130; b++) await must(call("POST", rows("participants"), admin, { event_id: ev.id, bib_number: String(b), runner_name: `Runner ${b}`, race_id: undefined }));
  s.op = await must(call("POST", rows("operators"), admin, { event_id: ev.id, callsign: "TEST700", full_name: "Made Up", phone: "555-0100" }));
  s.op2 = await must(call("POST", rows("operators"), admin, { event_id: ev.id, callsign: "TEST701", full_name: "Made Up Two" }));
  // an entry by radio from before, which the device still has to send
  s.prefix = (await must(call("POST", "/api/ecs/relay-prefix", admin, { eventId: ev.id, stationId: st[1].id, device: "device-number-one-1" }))).prefix;
  s.early = { bib: "120", type: "In", at: at(1) };
  await must(call("POST", "/api/ecs/relay-form", admin, { clientId: id(), eventId: ev.id, stationId: st[1].id, readBy: "TEST101", sheet: `${s.prefix}1`, rows: [{ kind: "bib", id: id(), ...s.early }] }));
  s.bulletin = (await list(call, admin, "bulletins", ev.id)).find((x) => x.subject === "Storm watch").id;
  await call("PATCH", rows("events", ev.id), admin, { backup: true });
  await run();
  s.tB = (await on("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token;
  s.tA = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token;
  await must(on("POST", "/api/ecs/backup/local", s.tB, { eventId: ev.id, by: "TEST100" }));
  return s;
}

/** What net control hears, types wrong, corrects, and does besides. */
async function netControl(s) {
  const { at, st, tB, ev } = s, sheet = `${s.prefix}2`, bib = (b, type, min, more = {}) => ({ kind: "bib", id: id(), bib: String(b), type, at: at(min), ...more });
  const form = (b) => must(on("POST", "/api/ecs/relay-form", tB, { clientId: id(), eventId: ev, stationId: st[1].id, readBy: "TEST101", callsign: "TEST100", ...b }));
  // the sheet of the station: as it was sent, a minute off, 20 minutes off, heard wrong (114 for 104), one that is corrected after, one that is deleted after
  await form({ sheet, rows: [
    { kind: "request", id: id(), type: "Water", item: "Twenty gallons of water", priority: "Urgent", at: at(61) }, { kind: "request", id: id(), type: "Food", item: "Ten sandwiches", priority: "Routine", at: at(62) },
    bib(100, "In", 60), bib(101, "In", 62), bib(102, "In", 84), bib(114, "In", 66), bib(105, "In", 68), bib(106, "In", 70), bib(990, "In", 72),
    { kind: "message", id: id(), content: "Road washed out at mile 47", priority: "Priority", at: at(63) }] });
  const updates = await list(on, tB, "participant_status_updates", ev), of = (b, m) => updates.find((u) => u.bib_number === String(b) && Math.abs(Date.parse(u.timestamp) - Date.parse(at(m))) < 1000);
  await must(on("PATCH", rows("participant_status_updates", of(105, 68).id), tB, { timestamp: at(50) }));
  await must(on("DELETE", rows("participant_status_updates", of(106, 70).id), tB));
  // the one from before the outage is corrected too
  await must(on("PATCH", rows("participant_status_updates", of(120, 1).id), tB, { timestamp: at(9) }));
  const food = (await list(on, tB, "resource_requests", ev)).find((r) => r.item === "Ten sandwiches"); await must(on("PATCH", rows("resource_requests", food.id), tB, { status: "Fulfilled", fulfilled_by: "Van 2" }));
  // without a sheet code, on paper
  await form({ rows: [bib(107, "In", 75), bib(108, "In", 76)] });
  // straight at net control
  await must(on("POST", "/api/ecs/sighting", tB, { eventId: ev, bib: "109", type: "DNF", stationId: st[1].id, at: at(80), clientId: id() + "0123456789", comment: "Ankle" }));
  await must(on("POST", "/api/ecs/sighting", tB, { eventId: ev, bib: "977", type: "In", stationId: st[1].id, at: at(81), clientId: id() + "0123456789" }));
  await must(on("POST", "/api/ecs/entry", tB, { kind: "log", clientId: id(), eventId: ev, at: at(82), data: { type: "note", content: "Shift changed at net control" } }));
  await must(on("PATCH", rows("operators", s.op.id), tB, { phone: "555-0199" }));
  await must(on("DELETE", rows("operators", s.op2.id), tB));
  await must(on("POST", rows("operators"), tB, { event_id: ev, callsign: "TEST702", full_name: "Came Later" }));
  await must(on("POST", rows("assignments"), tB, { event_id: ev, station_id: st[1].id, station_name: st[1].name, operator_callsign: "TEST702" }));
  await must(on("PATCH", rows("aide_stations", st[2].id), tB, { status: "Closed" }));
  // read a bulletin to two stations: one had pressed ACK before, and one did after. Issue and withdraw another one
  for (const [i, m] of [[0, 85], [2, 50]]) await must(on("POST", "/api/ecs/entry", tB, { kind: "ack", clientId: id(), eventId: ev, at: at(m), callsign: "TEST100", data: { bulletinId: s.bulletin, stationId: st[i].id, how: "voice" } }));
  const gone = await must(on("POST", rows("bulletins"), tB, { event_id: ev, subject: "From the backup server", message: "x" })); await must(on("PATCH", rows("bulletins", gone.id), tB, { withdrawn_at: at(90), withdrawn_by: "TEST100", withdrawn_why: "Not true" }));
  await must(on("PATCH", rows("events", ev), tB, { discussion: "<p>Written at net control</p>" }));
}

/** What is on the station's device. part: 0 all of it, 1 the first half, 2 the rest */
async function devices(s, part = 0) {
  const { at, st, tA, ev } = s, sheet = `${s.prefix}2`, now = Date.now();
  s.ids = s.ids || {}; const own = (k) => (s.ids[k] = s.ids[k] || id());
  const bib = (b, type, min, sh, more = {}) => ["/api/ecs/sighting", { eventId: ev, bib: String(b), type, stationId: st[1].id, at: new Date(Date.parse(at(min)) + 21000).toISOString(), held: now - Date.parse(at(min)), sheet: sh, clientId: own(`b${b}${min}`) + "abcdefghij", callsign: "TEST101", ...more }];
  const entry = (kind, k, min, data, more = {}) => ["/api/ecs/entry", { kind, clientId: own(k), eventId: ev, at: at(min), sheet, device: "device-number-one-1", callsign: "TEST101", data, ...more }];
  const all = [bib(120, "In", 1, `${s.prefix}1`, { last: true }),
    entry("request", "r1", 61, { type: "Water", item: "20 gallons of water", priority: "Urgent", station_name: st[1].name, via: "phone" }), entry("request", "r2", 62, { type: "Food", item: "Ten sandwiches", priority: "Routine", station_name: st[1].name, via: "phone", requested_by: "TEST101" }),
    entry("log", "m1", 63, { type: "communication", content: "Road washed out at mile 47!", from_callsign: "TEST101", from_station: st[1].name, to_station: "Net Control", priority: "Priority", message_type: "General" }),
    bib(100, "In", 60, sheet), bib(101, "In", 61, sheet), bib(102, "In", 64, sheet), bib(104, "In", 66, sheet), bib(105, "In", 68, sheet),
    bib(106, "In", 70, sheet), bib(990, "In", 72, sheet, { last: true }),
    entry("ack", "k1", 84, { bulletinId: s.bulletin, stationId: st[0].id, how: "device" }), entry("ack", "k2", 86, { bulletinId: s.bulletin, stationId: st[2].id, how: "device" }),
    // never read out, or from paper
    bib(107, "In", 75, `${s.prefix}3`), bib(110, "In", 90, `${s.prefix}3`), bib(977, "Out", 95, `${s.prefix}3`), bib(978, "In", 96, `${s.prefix}3`)];
  const half = 7;
  for (const [p, b] of part === 1 ? all.slice(0, half) : part === 2 ? all.slice(half) : all) await must(call("POST", p, tA, b));
}

/** What is in the event, without what is different each time. */
async function result(s) {
  const [u, p, r, l, o, as, st, rev, arr, ph, bu, ak] = await Promise.all(["participant_status_updates", "participants", "resource_requests", "event_logs", "operators", "assignments", "aide_stations", "reviews", "arrivals", "relay_forms", "bulletins", "bulletin_acks"].map((c) => list(call, who.su, c, s.ev)));
  const name = Object.fromEntries(st.map((x) => [x.id, x.name])), form = Object.fromEntries(ph.map((x, i) => [x.code, x.sheet || "paper"])), clean = (t) => String(t).replace(/([A-Z][a-z]{2} \d{1,2}, )?\d\d:\d\d/g, "(time)").replace(/(Confirmation code|Form:|form) (\d+)/g, (m, a, b) => `${a} ${form[b] || "?"}`);
  const ev = (await call("GET", rows("events", s.ev), who.su)).j, made = (x) => ["11", "12", "13", "99"].includes(x.bib_number) || x.item === "Water boxes";          // from full-event.mjs, at other times each run
  const min = (t, x) => (x && made(x) ? "" : Math.round((Date.parse(t) - Date.parse(s.at(0))) / 1000));
  return {
    entries: u.map((x) => [x.bib_number, p.find((q) => q.id === x.participant_id)?.bib_number, x.update_type, name[x.aide_station_id], min(x.timestamp, x), x.comment, form[x.form_code] || "", x.flag, x.via].join("|")).sort(),
    bibs: p.map((x) => [x.bib_number, x.runner_name, x.status, x.current_location_name, x.last_sighting_type, min(x.last_update_date || s.at(0), x), x.notes, x.pace_mph.toFixed(1), x.odd_flag].join("|")).sort(),
    requests: r.map((x) => [x.type, x.item, x.priority, x.status, x.fulfilled_by, x.station_name, x.requested_by, form[x.form_code] || "", x.relay_code.replace(s.prefix, ""), !!x.duplicate_of, x.notes, min(x.made_at || s.at(0), x)].join("|")).sort(),
    log: l.filter((x) => !/^\[(Catching up|Net control)\]/.test(x.content)).map((x) => [x.type, clean(x.content), x.from_callsign, x.from_station, x.acknowledged].join("|")).sort(),
    review: rev.filter((x) => !x.decision).map((x) => [x.kind, x.reason, x.mine?.bib || x.mine?.item, x.theirs?.bib || x.theirs?.item].join("|")).sort(),
    bulletins: [...bu.map((x) => [x.subject, !!x.withdrawn_at, x.withdrawn_why, bu.find((y) => y.id === x.replaced_by)?.subject].join("|")), ...ak.map((x) => [name[x.station_id], x.how, x.by, x.by === "TEST107" ? "" : min(x.at)].join("|"))].sort(),
    setup: [...o.map((x) => `${x.callsign} ${x.phone}`), ...as.map((x) => `${x.operator_callsign} ${name[x.station_id]}`), ...st.map((x) => `${x.name} ${x.status}`), ev.discussion].sort(),
    lost: [u.filter((x) => !p.some((q) => q.id === x.participant_id)).length, arr.filter((a) => a.kind === "bib" && a.record_id && !u.some((x) => x.id === a.record_id) && a.joined !== "review").length > 99],
  };
}
const back = (s, more = {}) => on("POST", "/api/ecs/backup/back", s.tB, { eventId: s.ev, go: true, by: "TEST100", ...more });
const done = async (s) => { for (const [ask, t] of [[on, admin2], [call, admin]]) await ask("DELETE", rows("events", s.ev), t); };
const twin = async (s, what) => {             // the backup server has exactly what the main server has
  await run(); const c = (await on("GET", "/api/ecs/backup/status", admin2)).j.copies.find((x) => x.id === s.ev);
  check(c.state === "ok" && !(await on("GET", rows("events", s.ev), s.tB)).j.copy.local && (await on("PATCH", rows("operators", s.op.id), s.tB, { phone: "1" })).s === 403, what, c);
};

// ---- the three orders
const out = {};
for (const [order, steps] of Object.entries({ "net control first": ["net", 0], "stations first": [0, "net"], mixed: [1, "net", 2], "stations first, and net control in two times": [0, "net", "again"] })) {
  const s = await start();
  await netControl(s);
  const look = await on("POST", "/api/ecs/backup/back", s.tB, { eventId: s.ev });
  check(look.s === 200 && !look.j.done && look.j.added > 10 && look.j.asks.length === 0, `${order}: first it only says what would happen`, look);
  for (const x of steps) {
    if (x === "net") { const r = await back(s); check(r.s === 200 && r.j.done, `${order}: the work is brought back`, r); }
    else if (x === "again") { await must(on("POST", "/api/ecs/backup/local", s.tB, { eventId: s.ev, take: true })); const r = await back(s); check(r.j?.done && r.j.added <= 1 && !r.j.changed && !r.j.deleted, "gone local again without doing anything: nothing but the line in the log", r); }
    else await devices(s, x);
  }
  out[order] = await result(s);
  await twin(s, `${order}: the backup server is a copy again`);
  check(!(await call("GET", `/api/ecs/backup/net?eventId=${s.ev}`, s.tA)).j.state, `${order}: stations are not told anymore that net control is away`);
  await done(s);
}
const first = out["net control first"];
const has = (k, t) => first[k].filter((x) => x.startsWith(t)).length;
check(has("entries", "102|") === 1 && has("entries", "105|") === 1 && has("entries", "106|") === 0 && has("entries", "107|") === 1 && has("entries", "120|") === 1 && has("requests", "Food") === 1 && first.log.filter((x) => x.includes("Road washed out")).length === 1, "nothing is in it twice, and what net control deleted is gone", first);
check(first.review.length === 5, "and what does not agree waits on Review", first.review);
for (const order of Object.keys(out).slice(1)) for (const k of Object.keys(first)) {
  const a = first[k], b = out[order][k], less = a.filter((x) => !b.includes(x)), more = b.filter((x) => !a.includes(x));
  check(JSON.stringify(a) === JSON.stringify(b), `${order}: the same ${k} as with net control first`, { "only net control first": less, "only here": more });
}
// ---- the link breaks
{
  const s = await start(); await netControl(s); await devices(s);
  const state = async () => (await on("GET", "/api/ecs/backup/status", admin2)).j.copies.find((x) => x.id === s.ev), write = (t) => on("PATCH", rows("operators", s.op.id), s.tB, { notes: t }), notes = async () => (await call("GET", rows("operators", s.op.id), who.su)).j.notes;
  const before = JSON.stringify(await result(s));
  link.mode = "down"; let r = await back(s); check(r.s === 400 && (await state()).state === "local" && (await write("one")).s === 200, "no connection: net control works on", r);
  link.mode = "cut"; r = await back(s); check(r.s === 400 && /has nothing of it/.test(r.x) && (await state()).state === "local" && (await write("two")).s === 200 && JSON.stringify(await result(s)) === before, "cut on the way: the main server has nothing of it, and work goes on", r);
  // the main server took it, and nobody here knows
  link.mode = "lost"; link.then = "down"; r = await back(s); check(r.s === 400 && /did not confirm/.test(r.x) && (await state()).state === "local", "the answer is lost: it says that it does not know", r);
  const took = await result(s); check(JSON.stringify(took) !== before && (await notes()) === "two", "although the main server has it");
  check((await write("three")).s === 200 && (await on("POST", "/api/ecs/sighting", s.tB, { eventId: s.ev, bib: "111", type: "In", stationId: s.st[1].id, at: s.at(100), clientId: id() + "0123456789" })).s === 200, "net control works on all the same");
  link.mode = ""; r = await back(s); check(r.j?.done && r.j.asks === undefined && r.j.added === 1 && (await notes()) === "three", "the next time only what came after that is added", r);
  const end = await result(s), plus = (k) => end[k].filter((x) => !took[k].includes(x)); check(plus("entries").length === 1 && end.entries.length === took.entries.length + 1 && end.requests.length === took.requests.length && end.log.length === took.log.length, "nothing is in it twice", [plus("entries"), plus("log")]);
  await twin(s, "and the backup server is a copy again");
  // lost, without doing anything after it
  await must(on("POST", "/api/ecs/backup/local", s.tB, { eventId: s.ev, take: true })); await write("four"); link.mode = "lost"; link.then = "down"; await back(s); link.mode = "";
  const again = JSON.stringify(await result(s)); r = await back(s); check(r.j?.done && JSON.stringify(await result(s)) === again && (await notes()) === "four", "lost, and then nothing new: confirmed without doing it again", r); await twin(s, "a copy again");
  // the answer is lost and the connection is there again at once
  await must(on("POST", "/api/ecs/backup/local", s.tB, { eventId: s.ev, take: true })); await write("five"); link.mode = "lost"; link.then = ""; r = await back(s); check(r.j?.done && (await notes()) === "five", "the answer is lost for a moment: it finds out by itself", r); await twin(s, "a copy again");
  // the backup server was restarted while it was sending
  await must(on("POST", "/api/ecs/backup/local", s.tB, { eventId: s.ev, take: true })); await write("six"); link.mode = "down"; await back(s);
  const su2 = (await on("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token, row = (await on("GET", rows("backup_copies") + `?filter=(event_id='${s.ev}')`, su2)).j.items[0];
  await on("PATCH", rows("backup_copies", row.id), su2, { state: "sending" }); check((await write("no")).s === 403, "while it is sent nobody changes anything"); link.mode = ""; r = await back(s); check(r.j?.done && (await notes()) === "six", "stopped while sending: it can be sent again", r);
  await done(s);
}

// ---- changed on both sides
{
  const s = await start(), A = (m, c, i, b) => must(call(m, rows(c, i), admin, b)), N = (m, c, i, b) => must(on(m, rows(c, i), s.tB, b)), one = async (c, i) => (await call("GET", rows(c, i), who.su)).j;
  const st2 = s.st[2].id, people = await list(call, admin, "participants", s.ev), p = (b) => people.find((x) => x.bib_number === String(b)).id;
  await A("PATCH", "operators", s.op.id, { phone: "555-0111", email: "a@example.org" }); await N("PATCH", "operators", s.op.id, { phone: "555-0122", notes: "From net control" });
  await A("PATCH", "aide_stations", st2, { notes: "From the main server" }); await N("DELETE", "aide_stations", st2);
  await A("DELETE", "operators", s.op2.id); await N("PATCH", "operators", s.op2.id, { full_name: "Changed" });
  await must(call("POST", "/api/ecs/sighting", admin, { eventId: s.ev, bib: "125", type: "In", stationId: s.st[1].id, at: s.at(40), clientId: id() + "0123456789" })); await N("DELETE", "participants", p(125));
  // the same new bib, one changed to a number that is new on the other side, and a bib that was deleted there
  const see = (ask, t, bib, min) => must(ask("POST", "/api/ecs/sighting", t, { eventId: s.ev, bib, type: "In", stationId: s.st[1].id, at: s.at(min), clientId: id() + "0123456789" }));
  await see(call, admin, "600", 41); await see(on, s.tB, "600", 55);
  await N("PATCH", "participants", p(126), { bib_number: "601" }); await see(call, admin, "601", 42);
  await A("DELETE", "participants", p(127)); await see(on, s.tB, "127", 43);
  await call("POST", rows("participants"), admin, { event_id: s.ev, bib_number: "602", runner_name: "Same Name" }); await on("POST", rows("participants"), s.tB, { event_id: s.ev, bib_number: "602", runner_name: "Other Name" });
  // a document, which has a file
  const fd = new FormData(); fd.set("event_id", s.ev); fd.set("name", "Map"); fd.set("file", new Blob([Buffer.from([0, 255, 10, 13, 200])], { type: "application/pdf" }), "map.pdf");
  const doc = await (await fetch(B + rows("event_documents"), { method: "POST", headers: { authorization: admin2 }, body: fd })).json();
  const before = JSON.stringify(await result(s)), look = await on("POST", "/api/ecs/backup/back", s.tB, { eventId: s.ev }), asks = look.j.asks, ask = (c, i) => asks.find((x) => x.key === `${c}:${i}`);
  check(asks.length === 4 && ask("operators", s.op.id)?.fields.length === 1 && ask("operators", s.op.id).fields[0].mine === "555-0122" && ask("operators", s.op.id).fields[0].main === "555-0111" && ask("aide_stations", st2)?.what === "deleted here" && ask("operators", s.op2.id)?.what === "deleted there" && ask("participants", p(125))?.what === "used", "only what changed on both sides is asked", asks);
  let r = await back(s); check(!r.j.done && r.j.asks.length === 4 && JSON.stringify(await result(s)) === before && (await on("PATCH", rows("operators", s.op.id), s.tB, { notes: "From net control" })).s === 200, "without answers nothing is brought back, and work goes on", r);
  r = await back(s, { answers: { [`operators:${s.op.id}`]: "mine", [`aide_stations:${st2}`]: "main", [`operators:${s.op2.id}`]: "mine", [`participants:${p(125)}`]: "main" } });
  const op = await one("operators", s.op.id), end = await list(call, admin, "participants", s.ev), ups = await list(call, admin, "participant_status_updates", s.ev), of = (b) => end.filter((x) => x.bib_number === b);
  check(r.j.done && op.phone === "555-0122" && op.email === "a@example.org" && op.notes === "From net control", "each side's own changes are kept, and the answer decides the rest", [r, op]);
  check((await one("aide_stations", st2)).notes === "From the main server" && (await one("operators", s.op2.id)).full_name === "Changed" && of("125").length === 1, "deleted on one side: as it was answered");
  check(of("600").length === 1 && ups.filter((u) => u.participant_id === of("600")[0].id).length === 2, "the same new bib on both sides is one bib, with both entries", of("600"));
  check(of("601").length === 1 && of("601")[0].id === p(126) && ups.filter((u) => u.participant_id === p(126)).length === 1 && !of("126").length, "a corrected bib number and a new bib with that number too", of("601"));
  check(of("127").length === 1 && ups.filter((u) => u.participant_id === of("127")[0].id).length === 1, "an entry for a bib that was deleted there is not lost", of("127"));
  check(of("602").length === 1 && /Other Name|Same Name/.test(of("602")[0].notes), "two names for one bib: both are kept", of("602"));
  const d = await one("event_documents", doc.id), file = Buffer.from(await (await fetch(`${process.env.PB_URL}/api/files/event_documents/${doc.id}/${d.file}?token=${(await call("POST", "/api/files/token", admin)).j?.token}`)).arrayBuffer());
  check(d.file === doc.file && file.equals(Buffer.from([0, 255, 10, 13, 200])), "a document comes along, with its file", [d, file.length]);
  await twin(s, "and the backup server is a copy again");
  const kept = (await call("GET", "/api/ecs/backup/status", admin)).j.main.before.filter((x) => x.event === s.ev); check(kept.length === 1 && (await call("GET", `/api/ecs/backup/older?id=${kept[0].id}`, admin)).j.records.operators.find((o) => o.id === s.op.id).phone === "555-0111", "the event from before can be saved on the main server", kept);
  await done(s);
}

// ---- the work of both backup servers, and what may not be done
{
  const s = await start(); await netControl(s);
  const su2 = (await on("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token;
  const get = async (c) => (await on("GET", rows(c) + `?perPage=500&filter=(event_id='${s.ev}')`, su2)).j.items, copy = (await get("backup_copies"))[0], base = (await get("backup_older")).find((x) => x.id === copy.base);
  let r = await back(s); check(r.j.done, "one brings its work back"); const end = JSON.stringify(await result(s));
  // the other one had the same work, from before it took over: it is offered again, as new
  await must(on("POST", "/api/ecs/backup/local", s.tB, { eventId: s.ev, take: true })); const now = (await get("backup_copies"))[0], b2 = (await get("backup_older")).find((x) => x.id === now.base);
  await on("PATCH", rows("backup_older", b2.id), su2, { data: base.data });
  r = await back(s); check(r.j?.done && JSON.stringify(await result(s)) === end, "the same work from the other one: nothing is in it twice", [r, (await result(s)).entries.length]);
  const put = (b, k = key) => fetch(`${process.env.PB_URL}/api/ecs/backup/${b.path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${k}` }, body: JSON.stringify(b) }).then((x) => x.status);
  check((await put({ path: "work", eventId: s.ev, work: "{}", sum: "x" }, "x".repeat(48))) === 401 && (await put({ path: "putfile", eventId: s.ev }, "")) === 401 && (await put({ path: "took", package: "a".repeat(20) }, "")) === 401, "nothing without a key");
  check((await put({ path: "work", eventId: s.ev, work: "{}", sum: "x" })) === 400 && (await put({ path: "putfile", eventId: s.ev, c: "event_documents", id: "../../x", name: "a", base64: "" })) === 400 && (await put({ path: "putfile", eventId: s.ev, c: "ecs_users", id: "a".repeat(15), name: "a", base64: "" })) === 400, "nor damaged, or to another place");
  await call("PATCH", rows("events", s.ev), admin, { backup: false }); check((await put({ path: "work", eventId: s.ev, work: "{}", sum: "x" })) === 403, "nor for an event that is not switched on");
  check((await back(s)).s === 400 && (await on("POST", "/api/ecs/backup/back", s.tB, { eventId: "x".repeat(15) })).s === 403, "nor when net control does not work there, or with another event's sign-in");
  await done(s);
}
await on("POST", "/api/ecs/backup/source", admin2, { on: false });
for (const k of (await call("GET", "/api/ecs/backup/status", admin)).j.main.keys) await call("POST", "/api/ecs/backup/key", admin, { revoke: k.id });
proxy.close(); console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
