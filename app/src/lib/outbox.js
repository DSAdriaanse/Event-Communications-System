// What people enter waits here until the server has it: bibs, bib checks, resource requests, log messages, notes and finished NCO
// tasks. Every entry is written to the device's storage the moment it is made, with its time, and removed only when the server
// has confirmed it. Each has its own id, so one that was sent but never answered can be sent again without being recorded twice.
// Only things that happened wait here. Changes to what others also change (a status, an assignment) need a connection.
//
// Needs the page to be open to send. Works the same with a good connection: the entry just does not wait long.
import { useEffect, useState } from "react";
import { recordCheck, recordEntry, recordSighting, takeBackEntry } from "@/api/ecs";
import { onResync } from "@/api/live";
import { pb } from "@/api/pb";
import { deviceId, isEmergency, mustAsk } from "@/lib/relay";

const KEY = "ecs_outbox";
const RETRY_MS = 15000;
const BACK_KEY = "ecs_outbox_back";  // [{ clientId, eventId, kind }]: taken back, and the server has to know
const ASK_MS = 10 * 60 * 1000;       // a request that may not be needed anymore waits this long for an answer, then goes anyway

// entries: { clientId, eventId, at, callsign, queued, tried?, sheet?, handed?, relayed?, form?, askedAt?, confirmed?, refused? } and
//   a bib:       { bib, type, stationId, stationName, comment }
//   the others:  { kind: "check" | "request" | "log" | "task" | "ack", data }
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const backs = () => { try { const v = JSON.parse(localStorage.getItem(BACK_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const watchers = new Set();
const settled = new Map();        // clientId -> function told what became of the entry
let sending = false, timer = null, started = false, problem = "";

/** Several tabs share the storage, so every change starts from what is there now. */
function change(fn) {
  localStorage.setItem(KEY, JSON.stringify(fn(read())));      // throws when the storage is full or blocked: the caller must know
  tell();
}
const patch = (ids, v) => change((all) => all.map((e) => (ids.includes(e.clientId) ? { ...e, ...v } : e)));
const tell = () => watchers.forEach((f) => f());

const session = () => {
  const t = pb.authStore.token;
  if (!t || !pb.authStore.isValid) return null;
  return t;
};

function again(ms = RETRY_MS) { clearTimeout(timer); timer = setTimeout(flush, ms); }

function send(e, unconfirmed) {
  // nothing else of this sheet is waiting: the server can compare it with what net control typed in
  const last = !!e.sheet && !read().some((x) => x.sheet === e.sheet && x.clientId !== e.clientId);
  if (!e.kind) { const { stationName, queued, relayed, tried, ...entry } = e; return recordSighting({ ...entry, last, held: Math.max(0, Date.now() - (queued || Date.now())) }); }
  if (e.kind === "check") return recordCheck({ ...e.data, eventId: e.eventId, clientId: e.clientId, callsign: e.callsign, made: e.at });
  return recordEntry({ kind: e.kind, clientId: e.clientId, eventId: e.eventId, at: e.at, callsign: e.callsign, relayed: e.relayed, sheet: e.sheet, last, form: e.form, device: deviceId(), unconfirmed, data: e.data });
}
export const reachable = async () => { try { return (await fetch("/api/ecs/health", { cache: "no-store", signal: AbortSignal.timeout(8000) })).ok; } catch { return false; } };

/** Send what is waiting: emergencies first, then oldest first. Stops at the first sign of no connection and tries again later. */
export async function flush() {
  clearTimeout(timer);
  if (sending) return;
  const skip = new Set();         // entries of another event, or waiting for an answer, for this round
  let asking = false;
  sending = true;
  try {
    for (const b of session() ? backs() : []) {
      try { await takeBackEntry(b); } catch (err) {
        if (!err.status || err.status === 429 || err.status >= 500) { problem = "offline"; again(); return; }
        if (err.status === 401 || err.status === 403) continue;        // when somebody signs in to that event again
      }
      localStorage.setItem(BACK_KEY, JSON.stringify(backs().filter((x) => x.clientId !== b.clientId)));
    }
    for (;;) {
      const left = read().filter((e) => !e.refused && !skip.has(e.clientId));
      const next = left.find(isEmergency) || left[0];
      if (!next) break;
      if (!session()) { if (await reachable()) problem = "signin"; else { problem = "offline"; again(); } break; }
      let unconfirmed = false;
      if (mustAsk(next, Date.now())) {
        if (!next.askedAt) {
          if (!(await reachable())) { problem = "offline"; again(); break; }
          patch([next.clientId], { askedAt: Date.now() });
        }
        if (Date.now() - (next.askedAt || Date.now()) < ASK_MS) { asking = true; problem = ""; skip.add(next.clientId); continue; }
        unconfirmed = true;       // nobody looked at this device: net control has to know about it anyway
      }
      // from here on the server may have it, also when no answer comes
      if (!next.tried) patch([next.clientId], { tried: true });
      try {
        const result = await send(next, unconfirmed);
        problem = "";
        change((all) => all.filter((e) => e.clientId !== next.clientId));
        settled.get(next.clientId)?.({ result });
      } catch (err) {
        if (err.status === 401) { problem = "signin"; break; }
        if (err.status === 403) { problem = "event"; skip.add(next.clientId); continue; }        // signed in to another event
        if (!err.status || err.status === 429 || err.status >= 500) { problem = "offline"; again(); break; }
        // the server will never take this one: keep it, say why, and let a person decide
        patch([next.clientId], { refused: err.message });
        settled.get(next.clientId)?.({ refused: err.message });
      } finally { settled.delete(next.clientId); }
    }
  } finally { sending = false; tell(); }
  if (asking && problem !== "offline") again(30000);
}

export function startOutbox() {
  if (started) return;
  started = true;
  window.addEventListener("online", () => flush());
  onResync(() => flush());                 // the server answers again
  window.addEventListener("storage", (e) => { if (e.key === KEY) tell(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  pb.authStore.onChange(() => again(300));
  flush();
}

/**
 * Save an entry and try to send it. Resolves with { result } or { refused } when the server answers within waitMs, else with
 * { waiting: true }: it is on the device and goes out later. Throws only when the device cannot store it.
 */
export function enter(entry, waitMs = 4000) {
  change((all) => [...all, { ...entry, queued: Date.now() }]);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ waiting: true }), waitMs);
    settled.set(entry.clientId, (r) => { clearTimeout(t); resolve(r); });
    flush().then(() => {
      if (read().some((e) => e.clientId === entry.clientId && !e.refused) && (problem === "offline" || problem === "signin")) { clearTimeout(t); settled.delete(entry.clientId); resolve({ waiting: true }); }
    });
  });
}

export const discard = (clientId) => change((all) => all.filter((e) => e.clientId !== clientId));
/**
 * It was a mistake: take it back. One that was sent, but not answered, may be on the server all the same, or still be on its way. So the
 * server is told too, as soon as there is a connection. kind: as in the entry, nothing for a bib.
 */
export function takeBack({ clientId, eventId, kind }) {
  const e = read().find((x) => x.clientId === clientId);
  if ((!e || e.tried) && !["check", "task", "ack"].includes(kind)) localStorage.setItem(BACK_KEY, JSON.stringify([...backs().filter((x) => x.clientId !== clientId), { clientId, eventId, kind: kind || "bib" }]));
  discard(clientId);
  flush();
}
export const isWaiting = (clientId) => read().some((e) => e.clientId === clientId);
/** These are on the sheet with this code. station: what the sheet is for. An entry that was logged without one gets it, so that both copies say the same. */
export const putOnSheet = (ids, sheet, station) => change((all) => all.map((e) => (!ids.includes(e.clientId) ? e
  : { ...e, sheet, ...(!station?.id ? {} : !e.kind && !e.stationId ? { stationId: station.id, stationName: station.name } : e.kind === "request" && !e.data.station_name ? { data: { ...e.data, station_name: station.name } } : {}) })));
/** They are in a message for net control (lib/handover.js), which has not been confirmed yet. false: not after all. */
export const markHanded = (ids, on = true) => patch(ids, { handed: on ? new Date().toISOString() : undefined });
/** Net control has them by radio; form: the confirmation code. They are still sent, so that net control gets the original. */
export const markRelayed = (ids, form = "") => patch(ids, { relayed: new Date().toISOString(), form });
/** "Still needed": send it now. */
export const confirmNeeded = (clientId) => { patch([clientId], { confirmed: true }); flush(); };
export const tryAgain = (clientId) => { patch([clientId], { refused: undefined }); flush(); };

/** { entries, problem }: what is still on this device, and why. */
export function useOutbox() {
  const [v, setV] = useState(() => ({ entries: read(), problem }));
  useEffect(() => {
    const f = () => setV({ entries: read(), problem });
    watchers.add(f);
    startOutbox();
    f();
    return () => { watchers.delete(f); };
  }, []);
  return v;
}
