// A station without a connection: what its volunteer reads to the radio operator, and when to say so. Pure, except for the codes.
const MIN = 60 * 1000;
export const PAPER_MIN = 15, RADIO_MIN = 60, MANY = 20, STALE_MIN = 30;

export const priorityOf = (e) => e.data?.priority || "Routine";
export const isEmergency = (e) => (e.kind === "request" || e.kind === "log") && priorityOf(e) === "Emergency";

/** A request this old may be settled by now, so a person says if it is still needed. Not for what was read out already, or an emergency. */
export const mustAsk = (e, t) => e.kind === "request" && !e.confirmed && !e.relayed && !isEmergency(e) && t - Date.parse(e.at) > STALE_MIN * MIN;

/** What belongs on the sheet for the radio operator, in the order of the paper form and Station Data Entry: { requests, bibs, messages }. */
export function relayList(entries) {
  const by = (a, b) => isEmergency(b) - isEmergency(a) || Date.parse(a.at) - Date.parse(b.at), e = entries.filter((x) => !x.refused);
  return { requests: e.filter((x) => x.kind === "request").sort(by), bibs: e.filter((x) => !x.kind).sort(by), messages: e.filter((x) => x.kind === "log" && x.data.type !== "note").sort(by) };
}
/** Those that are not on their way to net control yet: not read out, and not in a message (lib/handover.js). */
export const toRelay = (entries) => { const l = relayList(entries); return [...l.requests, ...l.bibs, ...l.messages].filter((e) => !e.relayed && !e.handed); };

/** How serious it is that entries are still on this device: 0, 1 (paper log, tell the radio operator) or 2 (read them out now). */
export function offlineLevel(entries, event, t) {
  const left = toRelay(entries);
  if (!left.length) return 0;
  const age = (t - Math.min(...left.map((e) => e.queued || Date.parse(e.at)))) / MIN;
  if (age >= (event?.offline_radio_min || RADIO_MIN)) return 2;
  return age >= (event?.offline_paper_min || PAPER_MIN) || left.length >= MANY ? 1 : 0;
}

/** "AS-01" -> "AS01"; without a short ID the first letters of the name: "Casa Blanca" -> "CB". The same rule is in pb_hooks/lib/entries.js. */
export function stationCode(id, name) {
  const short = String(id || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (short && short.length <= 6) return short;
  const words = String(name || "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return ((words.length > 1 ? words.map((w) => w[0]).join("") : words[0] || short).slice(0, 4)) || "X";
}

// ---- sheet codes: "CB-A7" is the 7th sheet of phone A at Casa Blanca. The server hands out "CB-A", so no two phones in an event share one.
const KEY = "ecs_relay", LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const load = () => { try { return { prefixes: {}, last: {}, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { prefixes: {}, last: {} }; } };
const keep = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: codes start again */ } };
const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export function deviceId() {
  const v = load();
  if (!v.device) { v.device = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); keep(v); }
  return v.device;
}

/** Get this device's prefix for a station while there is a connection. fetchPrefix: see api/ecs.js. */
export async function preparePrefix(eventId, station, fetchPrefix) {
  if (!station) return;
  const key = `${eventId}:${station.id}`, device = deviceId();
  if (load().prefixes[key]?.sure) return;
  try { const { prefix } = await fetchPrefix({ eventId, stationId: station.id, device }), v = load(); v.prefixes[key] = { prefix, sure: true }; keep(v); } catch { /* no connection: sheetCode makes one up */ }
}

/** The code for the next sheet of this device at this station. */
export function sheetCode(eventId, station) {
  const v = load(), key = `${eventId}:${station?.id || ""}`;
  // Never had a connection here: three letters at random. The server only gives out one or two, so this cannot be somebody else's.
  v.prefixes[key] ||= { prefix: `${stationCode(station?.station_id, station?.name)}-${[0, 0, 0].map(() => LETTERS[rnd(24)]).join("")}` };
  const p = v.prefixes[key].prefix;
  v.last[p] = (v.last[p] || 0) + 1;
  keep(v);
  return `${p}${v.last[p]}`;
}
