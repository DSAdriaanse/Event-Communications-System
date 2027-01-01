// What this station has from net control (lib/update.js). Only to look at: it changes nothing that was entered here, and is never sent back.
// The last few updates are kept, because the next one may start from an earlier one than the latest.
import { pb } from "@/api/pb";
import { plain, stationOfMessage } from "@/lib/exchange";
import { confirmMessage, messagesOf } from "@/lib/handover";
import { stationCode } from "@/lib/relay";
import { setOverlay } from "@/api/copy";
import { newerThan, saysSomething, withNet } from "@/lib/netRows";
import { apply, missingOf, readUpdate } from "@/lib/update";
import { knownStations } from "@/lib/who";

const KEY = "ecs_updates", KEEP = 5;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const keep = (v) => localStorage.setItem(KEY, JSON.stringify(v));             // throws when the device is full
export const dropUpdates = () => { try { localStorage.removeItem(KEY); } catch { /* nothing there */ } };
pb.authStore.onChange((token) => { if (!token) dropUpdates(); });             // signed out: like the offline copy

/** { have, at (ms), by, state, pending?: { ref, missing, total } } or null. */
export function updateOf(eventId, stationId) {
  const v = load();
  if (v?.eventId !== eventId || v.stationId !== stationId) return null;
  const p = v.pending;
  return { have: v.have, at: v.at, by: v.by, state: v.states[v.have] || null, pending: p && { ref: p.ref, total: p.total, missing: missingOf(p.total, p.lines) } };
}

/** Load a text. { error }, or { ref, number, missing: [lines still to come], again?: true, confirmed: [sheets] }. */
export function takeUpdate(raw, { event, station, stations, now }) {
  const tz = event.timezone || "America/Phoenix", u = readUpdate(raw, { eventId: event.id, tz, now });
  if (u.error) return u;
  if (!station) return { error: "Choose your station first." };
  const to = stationOfMessage({ station: u.station, sheet: u.ref }, stations.length ? stations : [station], stationCode);
  if (!to) return { error: `This update is for "${u.station}", which is not a station that this device knows.` };
  if (to.id !== station.id) return { error: `This update is for ${plain(to.name)}, and you are at ${plain(station.name)}.` };
  const old = load(), v = old?.eventId === event.id && old.stationId === station.id ? old : { eventId: event.id, stationId: station.id, have: 0, states: {} };
  Object.assign(v, { stationName: station.name, tz, places: stations.map(({ id, name, station_id }) => ({ id, name, station_id })) });
  if (u.number === v.have) return { ref: u.ref, number: u.number, missing: [], again: true, confirmed: [] };
  if (u.number < v.have) return { error: `Update ${u.number} is older than what you have: update ${v.have}.` };
  if (u.base && !v.states[u.base]) return { error: `Update ${u.number} has only what changed since update ${u.base}, and you have ${v.have ? `update ${v.have}` : "none yet"}. Ask net control for an update with everything.` };
  const lines = { ...(v.pending?.ref === u.ref ? v.pending.lines : {}), ...u.lines }, missing = missingOf(u.total, lines);
  if (missing.length) { keep({ ...v, pending: { ref: u.ref, number: u.number, total: u.total, lines } }); return { ref: u.ref, number: u.number, missing, confirmed: [] }; }
  const state = apply(u.base ? v.states[u.base] : null, Object.keys(lines).map(Number).sort((a, b) => a - b).map((n) => lines[n]), { tz, now });
  // bulletins, messages and confirmations only add up, whatever update this one started from
  const had = v.states[v.have];
  if (had) ["BUL", "MSG", "GOT"].forEach((k) => { const old = had[k] || []; state[k] = [...old, ...state[k].filter((x) => !old.includes(x))]; });
  const states = Object.fromEntries([...Object.entries(v.states), [u.number, state]].slice(-KEEP));
  keep({ eventId: v.eventId, stationId: v.stationId, stationName: v.stationName, tz, places: v.places, have: u.number, at: u.sentAt, by: u.by, states });
  const confirmed = messagesOf(event.id).filter((m) => !m.form).flatMap((m) => { const hit = state.GOT.map((x) => x.split(" ")).find(([sheet]) => sheet.toUpperCase() === m.sheet.toUpperCase()); if (!hit) return []; confirmMessage(m, hit[1]); return [m.sheet]; });
  return { ref: u.ref, number: u.number, missing: [], confirmed };
}

/** What the pages lay over their lists while there is no connection: see lib/netRows.js. null: nothing for this event. */
function forPages(eventId) {
  const v = load(), state = v?.eventId === eventId ? v.states[v.have] : null;
  if (!state) return null;
  const known = knownStations(eventId), stations = known.length ? known : v.places || [], name = v.stationName || stations.find((s) => s.id === v.stationId)?.name;
  return name ? { eventId, state, at: v.at, number: v.have, station: { name }, stations, tz: v.tz || "America/Phoenix", now: Date.now() } : null;
}
export const startFromNet = () => setOverlay((col, rows, eventId, copyAt) => { const c = forPages(eventId); return c ? withNet(col, rows, { ...c, copyAt }) : rows; });

/** For the note on a page: { number, at } when what it shows has an update in it. copyAt: ms, 0 without a copy. */
export function netOn(col, eventId, copyAt) {
  const c = forPages(eventId);
  return c && newerThan(c.at, copyAt) && saysSomething(col, c.state) ? { number: c.number, at: c.at } : null;
}
