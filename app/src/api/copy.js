// The last known state of one event, kept on this device, so that all of ECS can be opened again without a connection.
// api/ecs.js answers from it when the server does not. It is only for looking at: what people enter goes to lib/outbox.js.
//
// Taken every few minutes while somebody is signed in to ECS, and forgotten when they sign out, when the PIN changes, or after a week.
import { useEffect, useState } from "react";
import { onDown, onResync } from "./live";
import { pb } from "./pb";
import { localQuery } from "@/lib/localQuery";

const KEY = "ecs_copy", CACHE = "ecs-data", FILE = "/event-copy", KEEP_MS = 7 * 24 * 3600 * 1000;
const OPEN = "ecs_copy_open";
const LOGS = 2000;      // the newest ones

let held = null;        // promise of what is stored, read once
let memory = null;      // about the copy in `held`, when it could not be stored (no https, or no room): it lasts as long as the tab
let shown = false;      // something from the copy is on the screen
const watchers = new Set();
const tell = () => watchers.forEach((f) => f());
const possible = () => typeof caches !== "undefined";          // needs https

/** { eventId, eventName, tz, at } or null, without reading the whole copy. */
export function copyInfo() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return possible() && v?.eventId ? v : null; } catch { return null; }
}

/** The same, also for a copy that is only in this tab. */
export const copyNow = () => copyInfo() || memory;
/** Its tables, or null. */
export const copyTables = async (eventId) => { const d = await read(); return d?.eventId === eventId ? d.tables : null; };

export function dropCopy() {
  held = null; memory = null; shown = false;
  try { localStorage.removeItem(KEY); sessionStorage.removeItem(OPEN); } catch { /* nothing there */ }
  if (possible()) caches.has(CACHE).then((h) => h && caches.open(CACHE).then((c) => c.delete(FILE))).catch(() => {});
  tell();
}

const read = () => (held ||= (async () => {
  const info = copyInfo();
  if (!info) return null;
  try { const d = await (await (await caches.open(CACHE)).match(FILE))?.json(); return d?.eventId === info.eventId ? d : null; } catch { return null; }
})());

// What a station heard from net control by radio, laid over the lists when they are read (lib/fromNet.js). Never stored here.
let overlay = null;
export const setOverlay = (fn) => { overlay = fn; };
const lay = (col, rows, query, d) => (overlay && (query?.event_id || d) ? overlay(col, rows, query?.event_id || d.eventId, Date.parse(d?.at) || 0) : rows);

/** What the server would have answered, as far as the copy goes. undefined: not in there. */
export async function fromCopy(col, query, sort, limit) {
  const d = await read(), ours = d && !(query?.event_id && query.event_id !== d.eventId), rows = lay(col, ours ? d.tables[col] : undefined, query, ours ? d : null);
  if (!rows) return undefined;
  if (ours && !shown) { shown = true; tell(); }
  return localQuery(rows, query, sort, limit);
}
export async function countCopy(col, query) {
  const d = await read(), rows = d?.tables?.[col];
  return rows && query?.event_id === d.eventId ? localQuery(rows, query).length : undefined;
}

const ALL = ["aide_stations", "frequencies", "operators", "assignments", "resource_requests", "participants", "races", "race_stops", "nco_tasks", "bulletins", "bulletin_acks"];

/** Take a new copy of this event. fetch(collection, filter, sort, limit) asks the server only. Resolves to its tables, or null when it could not be kept. */
export async function takeCopy(eventId, fetch) {
  const token = pb.authStore.token, E = { event_id: eventId }, old = await read();
  const [events, logs, marks, ...rest] = await Promise.all([fetch("events", { id: eventId }), fetch("event_logs", E, "-created_date", LOGS), fetch("event_overlays", E, "", 0, "id,updated_date"), ...ALL.map((c) => fetch(c, E))]);
  if (!events[0]) return null;
  // course files are large and hardly ever change
  const sign = JSON.stringify(marks.map((m) => [m.id, m.updated_date])), keep = old?.eventId === eventId && old.overlays === sign;
  const overlays = keep ? old.tables.event_overlays : await fetch("event_overlays", E);
  const { pin, new_pin, ...event } = events[0];                // an admin gets the PIN too: never store it
  const d = { eventId, at: new Date().toISOString(), overlays: sign, tables: { events: [event], event_logs: logs, event_overlays: overlays, ...Object.fromEntries(ALL.map((c, i) => [c, rest[i]])) } };
  const ours = () => pb.authStore.token && (pb.authStore.token === token || pb.authStore.isValid);
  if (!ours()) return null;                                    // signed out meanwhile
  const info = { eventId, eventName: event.name, tz: event.timezone, at: d.at };
  try {
    await (await caches.open(CACHE)).put(FILE, new Response(JSON.stringify(d), { headers: { "content-type": "application/json" } }));
    localStorage.setItem(KEY, JSON.stringify(info));
    memory = null;
  } catch {
    if (copyInfo()?.eventId === eventId) return null;          // no room for the new one: the last one stays
    held = Promise.resolve(d); memory = info;
    return d.tables;
  }
  if (!ours()) { dropCopy(); return null; }
  held = Promise.resolve(d);
  navigator.storage?.persist?.().catch(() => {});
  return d.tables;
}

/** ECS was opened from the copy, without a sign-in that the server has checked. */
export const openedFromCopy = () => { try { return sessionStorage.getItem(OPEN) === "1" && !!copyInfo(); } catch { return false; } };
export function setOpenedFromCopy(on) { try { if (on) sessionStorage.setItem(OPEN, "1"); else sessionStorage.removeItem(OPEN); } catch { /* private mode */ } }

/** { at, tz } while what is on the screen comes from the copy, else null. */
export function useCopyShown() {
  const [v, setV] = useState(shown);
  useEffect(() => { const f = () => setV(shown); watchers.add(f); f(); return () => { watchers.delete(f); }; }, []);
  return v ? copyNow() : null;
}

/** Rejects as soon as the server stops answering, so that a dead link does not keep a page waiting. */
export function untilDown() {
  let off = () => {};
  const p = new Promise((_, no) => { off = onDown(() => no(Object.assign(new Error("No connection to the server."), { status: 0 }))); });
  p.catch(() => {});
  return [p, () => off()];
}

export function startCopy() {
  onResync(() => { if (shown) { shown = false; tell(); } });     // pages load again from the server
  pb.authStore.onChange((token) => { if (!token) dropCopy(); });
  const info = copyInfo();
  if (info && !(Date.now() - Date.parse(info.at) < KEEP_MS)) dropCopy();
}
