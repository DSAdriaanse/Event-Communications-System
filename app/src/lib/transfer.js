// A whole event as a file (server: pocketbase/pb_hooks/lib/transfer.js). Pure: no network, no page.
//   { format: "ecs-event", version, exported_at, event: {...}, lists: {...}, records: { collection: [record, ...] }, seal }
// seal: a number made from the event and its records. When it does not fit anymore, somebody changed the file, which is allowed.
export const FORMAT = "ecs-event", VERSION = 2;
const PART_CHARS = 1500000;

/** 53 bits of a text (cyrb53). crypto.subtle would need https. */
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}
const sealOf = (f) => hash(JSON.stringify([f.event, f.records]));
export const isEdited = (file) => file.seal !== sealOf(file);

/** What the server sent, as a file: every record with its fields in the same order. */
export function toFile({ collections, fields, ...head }, records) {
  const tidy = (r, order) => Object.fromEntries([...order.filter((k) => k in r), ...Object.keys(r).filter((k) => !order.includes(k))].map((k) => [k, r[k]]));
  const f = { ...head, event: tidy(head.event, fields.events), records: Object.fromEntries(collections.map((c) => [c, records[c].map((r) => tidy(r, fields[c]))])) };
  return { ...f, seal: sealOf(f) };
}

/** { file } or { error } */
export function readFile(text) {
  let f;
  try { f = JSON.parse(text); } catch (e) { return { error: `This is not a whole event file: ${e.message}` }; }
  if (f?._meta && !f.format) return { error: "This file is from an older ECS, which left parts of the event out. Export the event again with this version." };
  if (f?.format !== FORMAT || !f.event?.id || !f.records || typeof f.records !== "object") return { error: "This is not an event file of ECS." };
  if (f.version > VERSION) return { error: "This file comes from a newer ECS. Update ECS here first." };
  const bad = Object.entries(f.records).find(([, rows]) => !Array.isArray(rows) || rows.some((r) => !r || typeof r !== "object"));
  if (bad) return { error: `"${bad[0]}" in this file is not a list of records.` };
  return { file: f };
}
export const countsOf = (file) => Object.fromEntries(Object.entries(file.records).map(([c, rows]) => [c, rows.length]));

const ABC = "abcdefghijklmnopqrstuvwxyz0123456789";
const newId = () => { let s = ""; while (s.length < 15) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 252 && s.length < 15) s += ABC[b % 36]; return s; };

/**
 * The same event with new ids, for a copy next to the original. An id can be anywhere: in a link, a list, or the text of what a phone
 * sent. They are long and random, so each place where one stands is one to change. eventId: the id that the event gets, if it is known.
 */
export function renumber(file, eventId) {
  const ids = new Map([[file.event.id, eventId || newId()]]);
  Object.values(file.records).forEach((rows) => rows.forEach((r) => {
    if (r.id) ids.set(r.id, newId());
    // what a phone sent is looked up by the id that the phone gave it, of which the record's id is the start
    if (r.id && r.client_id?.length > 15 && r.client_id.startsWith(r.id)) ids.set(r.client_id, ids.get(r.id) + r.client_id.slice(r.id.length));
  }));
  const swap = (s) => s.replace(/[A-Za-z0-9_-]{15,}/g, (x) => ids.get(x) ?? x);
  const walk = (v) => (typeof v === "string" ? swap(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? (v.base64 ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [swap(k), walk(x)]))) : v);
  return { ...file, event: walk(file.event), records: walk(file.records) };
}

/** Records that somebody added to the file by hand need no id or event. */
export function complete(file) {
  return { ...file, records: Object.fromEntries(Object.entries(file.records).map(([c, rows]) => [c, rows.map((r) => ({ ...r, id: r.id || newId(), event_id: file.event.id }))])) };
}

/** The pieces to send, as JSON of [{ c, r }]. order: the collections in the order in which the server takes them. */
export function partsOf(file, order) {
  const names = [...order.filter((c) => file.records[c]), ...Object.keys(file.records).filter((c) => !order.includes(c))], out = [];
  let list = [], size = 0;
  const cut = () => { if (list.length) out.push(`[${list.join()}]`); list = []; size = 0; };
  names.forEach((c) => file.records[c].forEach((r) => { const s = JSON.stringify({ c, r }); if (size && size + s.length > PART_CHARS) cut(); list.push(s); size += s.length; }));
  cut();
  return out;
}

/** Save an event file on this device. when: for its name */
export function downloadEventFile(file, when) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: "application/json" }));
  a.download = `ECS ${file.event.name.replace(/[^\p{L}\p{N} ._-]/gu, "")} ${when}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
