// A whole event to a file and back: nothing left out, nothing changed, nothing half. See README for the environment.
import assert from "node:assert/strict";
import { complete, countsOf, isEdited, partsOf, readFile, renumber, toFile } from "../../app/src/lib/transfer.js";
import { call, fullEvent, sessions } from "./full-event.mjs";
let bad = 0; const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : " " + JSON.stringify(got)?.slice(0, 900)}`); if (!ok) bad++; };
const S = await sessions(), { admin, su } = S;
const must = (r) => { if (r.s > 299) throw new Error(`${r.s} ${r.x.slice(0, 500)}`); return r.j; };
// the same steps as app/src/api/ecs.js
async function take(id, t = admin) {
  const head = must(await call("GET", `/api/ecs/export?eventId=${id}`, t)), records = {};
  for (const c of head.collections) { records[c] = []; for (let after = ""; ;) { const r = must(await call("GET", `/api/ecs/export?eventId=${id}&collection=${c}&after=${after}`, t)); records[c].push(...r.rows); if (!r.next) break; after = r.next; } }
  return toFile(head, records);
}
async function bring(file, replace = "", t = admin, x = {}) {
  const a = await call("POST", "/api/ecs/import/start", t, { eventId: file.event.id }); if (a.s !== 200) return a;
  const same = replace ? replace === file.event.id : !a.j.taken, f = complete(same ? file : renumber(complete(file), replace)), parts = partsOf(f, Object.keys(file.records));
  for (const [n, data] of parts.entries()) must(await call("POST", "/api/ecs/import/part", t, { importId: a.j.importId, n, data }));
  return call("POST", "/api/ecs/import/finish", t, { importId: a.j.importId, parts: parts.length, event: f.event, lists: f.lists, counts: countsOf(f), replace, edited: isEdited(file), ...x });
}
/** A document gets a new id each time; what is in it, its file too, has to be the same. */
const noId = (f) => { const x = structuredClone(body(f)); x.records.event_documents.forEach((d) => { delete d.id; }); return x; };
const body = (f) => ({ event: f.event, records: f.records });
/** Ids by the order in which they turn up, so that a copy can be compared with its original. */
const shape = (f) => { const ids = new Map(); [f.event, ...Object.values(f.records).flat()].forEach((r) => ids.set(r.id, 0)); const names = Object.keys(f.records);
  const flat = (v) => (Array.isArray(v) ? v.map(flat) : v && typeof v === "object" ? Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, flat(x)]) : v);          // the server sends the keys of an object in any order
  const key = (r) => JSON.stringify(flat(r)).replace(/[a-z0-9]{15,}/g, (x) => ([...ids.keys()].some((i) => x === i || (x.length > 15 && x.startsWith(i))) ? "#" : x));
  return JSON.stringify([key(f.event), ...names.map((c) => [c, f.records[c].map(key).sort()])]); };

const { ev, st } = await fullEvent(S), file = await take(ev.id);
const cols = (await call("GET", "/api/collections?perPage=200", su)).j.items, events = cols.find((c) => c.name === "events").id;
const ours = cols.filter((c) => c.fields.some((f) => f.name === "event_id" && f.type === "relation" && f.collectionId === events));
check(ours.map((c) => c.name).sort().join() === Object.keys(file.records).sort().join(), "every collection of an event is in the file", [ours.map((c) => c.name), Object.keys(file.records)]);
check(ours.every((c) => file.records[c.name].length), "the test event has something in each of them: add to full-event.mjs what is new", ours.filter((c) => !file.records[c.name].length).map((c) => c.name));
for (const c of [...ours, cols.find((x) => x.name === "events")]) {
  const own = c.name === "events" ? [file.event] : file.records[c.name], left = c.fields.map((f) => f.name).filter((f) => !(f in own[0]) && !["report_key", "ai_key", "backup", "backup_primary"].includes(f));
  if (left.length) check(false, `${c.name}: every field`, left);
}
check(!JSON.stringify(file).includes((await call("GET", `/api/ecs/report-key?eventId=${ev.id}`, admin)).j.key), "not the key of the report links");
check(file.event.pin === "7391" && file.records.event_documents[0].file.base64 === "AP8KUGVybWl0yMnK", "with the PIN, and with the files of documents", file.records.event_documents[0]);
const { file: again, error } = readFile(JSON.stringify(file)); check(!error && !isEdited(again) && isEdited({ ...again, event: { ...again.event, name: "x" } }), "the file is read, and shows whether it was changed", error);

const copy = await bring(again); check(copy.s === 200 && copy.j.eventId !== ev.id, "a copy next to the original", copy.x);
const c1 = await take(copy.j.eventId); check(shape(c1) === shape(file), "has everything, with links to its own records", [shape(c1).slice(0, 300), shape(file).slice(0, 300)]);
check(!JSON.stringify(body(c1)).includes(ev.id) && !file.records.aide_stations.some((s) => JSON.stringify(c1).includes(s.id)), "and nothing that points at the original");
assert.deepEqual(body(await take(ev.id)), body(file)); check(true, "the original did not change");
const evToken = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: ev.id, pin: "7391" })).j.token;
const doc = (await call("GET", `/api/collections/event_documents/records?filter=${encodeURIComponent(`event_id="${copy.j.eventId}"`)}`, admin)).j.items[0];
const get = await fetch(`${process.env.PB_URL}/api/files/event_documents/${doc.id}/${doc.file}?token=${(await call("POST", "/api/files/token", admin)).j?.token || ""}`), bytes = Buffer.from(await get.arrayBuffer()).toString("base64"); check(bytes === "AP8KUGVybWl0yMnK" && /^permit_[a-z0-9]{10}\.bin$/.test(doc.file), "the document of the copy opens", [get.status, bytes.slice(0, 60), doc.file]);

// in place: a phone that was signed in goes on, and does not send in a second time what is there
const edited = structuredClone(file); edited.records.participants[0].notes = "Changed in the file"; edited.records.frequencies.push({ name: "Added by hand", frequency_mhz: 146.4 });
await call("PATCH", `/api/collections/aide_stations/records/${st[0].id}`, admin, { name: "Changed since" });
let r = await bring(edited, ev.id); check(r.s === 200 && r.j.eventId === ev.id, "replaced by an edited file", r.x);
const after = await take(ev.id), added = after.records.frequencies.find((x) => x.name === "Added by hand"); check(!!added?.id, "a record that was added by hand", added);
after.records.frequencies = after.records.frequencies.filter((x) => x !== added); edited.records.frequencies.pop();
assert.deepEqual(noId(after), noId(edited)); check(true, "is what was in the file, and nothing else");
check((await call("GET", `/api/collections/participants/records`, evToken)).j.totalItems === file.records.participants.length, "who was signed in still is");
const line = file.records.participant_status_updates.find((x) => x.client_id && x.update_type === "In"), n = after.records.participant_status_updates.length;
await call("POST", "/api/ecs/sighting", evToken, { clientId: line.client_id, eventId: ev.id, bib: line.bib_number, type: line.update_type, stationId: line.aide_station_id, at: line.timestamp });
check((await take(ev.id)).records.participant_status_updates.length === n, "an entry that a phone sends again is not doubled");

const fixed = structuredClone(file), wrongBib = fixed.records.participant_status_updates.find((x) => x.update_type === "DNF"); wrongBib.update_type = "Out"; fixed.records.participants.find((x) => x.bib_number === "13").bib_number = "31";
r = await bring(fixed, ev.id); const f2 = (await take(ev.id)).records.participants; check(r.s === 200 && f2.find((x) => x.bib_number === "12").last_sighting_type === "Out" && f2.find((x) => x.bib_number === "31").bib_key === `${ev.id}:31`, "an entry corrected in the file: where the runner is follows", f2);
// to a server that does not have it
await call("DELETE", `/api/collections/events/records/${ev.id}`, admin);
r = await bring(again); const back = await take(ev.id); check(r.s === 200 && r.j.eventId === ev.id, "an event that is not here keeps its ids", r.x);
assert.deepEqual(noId(back), noId(file)); check(true, "and is the same to the last field");

// all or nothing
const same = (a, b) => { try { assert.deepEqual(a, b); return true; } catch { return false; } };
const before = body(await take(ev.id)), refused = async (what, change, re, x) => { const f = structuredClone(file); change(f); const q = await bring(f, ev.id, admin, x); check(q.s === 400 && re.test(q.j.message) && same(body(await take(ev.id)), before), `refused, nothing changed: ${what}`, q.x); };
await refused("a bib without a number", (f) => { f.records.participants[1].bib_number = ""; }, /Nothing was imported.*participants/);
await refused("the same record twice", (f) => { f.records.operators.push(f.records.operators[0]); }, /twice/);
await refused("a race's stop without its station", (f) => { f.records.aide_stations.pop(); f.records.bulletin_acks = []; }, /race_stops/);
await refused("a collection that ECS does not know", (f) => { f.records.nonsense = [{ a: 1 }]; }, /does not know/);
await refused("a part that did not arrive", () => {}, /not all of the file/, { parts: 99 });
await new Promise((ok) => setTimeout(ok, 1500)); check((await take(ev.id)).records.event_documents[0].file.base64 === "AP8KUGVybWl0yMnK", "the file of a document is still there a while after its event was replaced");
const half = structuredClone(file); half.records.operators = []; r = await bring(half, ev.id); check(r.s === 200 && (await take(ev.id)).records.assignments.length === 1, "somebody took the operators out: the rest is imported", r.x);
const odd = structuredClone(file); odd.records.operators[0].role = "Drone pilot"; odd.lists.role.push("Drone pilot"); r = await bring(odd, ev.id); check(r.s === 200 && (await call("GET", "/api/ecs/site")).j.lists.find((l) => l.key === "role").items.includes("Drone pilot"), "a name from another server's list is added to the list here", r.x);

check((await call("GET", `/api/ecs/export?eventId=${copy.j.eventId}`, evToken)).s === 403 && (await call("GET", `/api/ecs/export?eventId=${ev.id}`)).s === 401, "no export of another event, none without a sign-in");
for (const p of ["start", "part", "finish"]) check((await call("POST", `/api/ecs/import/${p}`, evToken, { importId: "x" })).s === 403, `import/${p}: admins only`);
check(/older ECS/.test(readFile('{"_meta":{}}').error) && /not an event file/.test(readFile("{}").error) && /not a whole/.test(readFile("{").error), "other files are refused with the reason");
check((await call("GET", "/api/collections/import_parts/records", su)).j.items.every((x) => x.import_id) && (await call("GET", "/api/collections/import_parts/records", admin)).s !== 200, "the pieces are not for reading");
const role = (await call("GET", "/api/ecs/site")).j.lists.find((l) => l.key === "role").items.filter((x) => x !== "Drone pilot"); for (const x of [ev.id, copy.j.eventId]) await call("DELETE", `/api/collections/events/records/${x}`, admin); await call("POST", "/api/ecs/lists", admin, { key: "role", items: role.map((name) => ({ name, was: name })) });
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
