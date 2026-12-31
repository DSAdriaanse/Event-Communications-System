// What this station has from net control (lib/update.js). Only to look at: it changes nothing that was entered here, and is never sent back.
// The last few updates are kept, because the next one may start from an earlier one than the latest.
import { pb } from "@/api/pb";
import { plain, stationOfMessage } from "@/lib/exchange";
import { confirmMessage, messagesOf } from "@/lib/handover";
import { stationCode } from "@/lib/relay";
import { apply, missingOf, readUpdate } from "@/lib/update";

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
  if (u.number === v.have) return { ref: u.ref, number: u.number, missing: [], again: true, confirmed: [] };
  if (u.number < v.have) return { error: `Update ${u.number} is older than what you have: update ${v.have}.` };
  if (u.base && !v.states[u.base]) return { error: `Update ${u.number} has only what changed since update ${u.base}, and you have ${v.have ? `update ${v.have}` : "none yet"}. Ask net control for an update with everything.` };
  const lines = { ...(v.pending?.ref === u.ref ? v.pending.lines : {}), ...u.lines }, missing = missingOf(u.total, lines);
  if (missing.length) { keep({ ...v, pending: { ref: u.ref, number: u.number, total: u.total, lines } }); return { ref: u.ref, number: u.number, missing, confirmed: [] }; }
  const state = apply(u.base ? v.states[u.base] : null, Object.keys(lines).map(Number).sort((a, b) => a - b).map((n) => lines[n]), { tz, now });
  // messages and confirmations only add up, whatever update this one started from
  const had = v.states[v.have];
  if (had) ["MSG", "GOT"].forEach((k) => { state[k] = [...had[k], ...state[k].filter((x) => !had[k].includes(x))]; });
  const states = Object.fromEntries([...Object.entries(v.states), [u.number, state]].slice(-KEEP));
  keep({ eventId: v.eventId, stationId: v.stationId, have: u.number, at: u.sentAt, by: u.by, states });
  const confirmed = messagesOf(event.id).filter((m) => !m.form).flatMap((m) => { const hit = state.GOT.map((x) => x.split(" ")).find(([sheet]) => sheet.toUpperCase() === m.sheet.toUpperCase()); if (!hit) return []; confirmMessage(m, hit[1]); return [m.sheet]; });
  return { ref: u.ref, number: u.number, missing: [], confirmed };
}
