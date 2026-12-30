// Bib entries wait here until the server has them. Every entry is written to the phone's storage the moment it is
// tapped, with its time, and removed only when the server has confirmed it. Each has its own id, so one that was sent but
// never answered can be sent again without being recorded twice.
//
// Needs the page to be open to send. Works the same with a good connection: the entry just does not wait long.
import { useEffect, useState } from "react";
import { recordSighting } from "@/api/ecs";
import { pb } from "@/api/pb";

const KEY = "ecs_outbox";
const RETRY_MS = 15000;

// entries: { clientId, eventId, bib, type, stationId, stationName, comment, callsign, at, refused? }
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const watchers = new Set();
const settled = new Map();        // clientId -> function told what became of the entry
let sending = false, timer = null, started = false, problem = "";

/** Several tabs share the storage, so every change starts from what is there now. */
function change(fn) {
  localStorage.setItem(KEY, JSON.stringify(fn(read())));      // throws when the storage is full or blocked: the caller must know
  tell();
}
const tell = () => watchers.forEach((f) => f());

const session = () => {
  const t = pb.authStore.token;
  if (!t || !pb.authStore.isValid) return null;
  return t;
};

function again(ms = RETRY_MS) { clearTimeout(timer); timer = setTimeout(flush, ms); }

/** Send what is waiting, oldest first. Stops at the first sign of no connection and tries again later. */
export async function flush() {
  clearTimeout(timer);
  if (sending) return;
  const skip = new Set();         // entries of another event, for this round
  sending = true;
  try {
    for (;;) {
      const next = read().find((e) => !e.refused && !skip.has(e.clientId));
      if (!next) break;
      if (!session()) { problem = "signin"; break; }
      const { stationName, ...entry } = next;
      try {
        const result = await recordSighting(entry);
        problem = "";
        change((all) => all.filter((e) => e.clientId !== next.clientId));
        settled.get(next.clientId)?.({ result });
      } catch (err) {
        if (err.status === 401) { problem = "signin"; break; }
        if (err.status === 403) { problem = "event"; skip.add(next.clientId); continue; }        // signed in to another event
        if (!err.status || err.status === 429 || err.status >= 500) { problem = "offline"; again(); break; }
        // the server will never take this one: keep it, say why, and let a person decide
        change((all) => all.map((e) => (e.clientId === next.clientId ? { ...e, refused: err.message } : e)));
        settled.get(next.clientId)?.({ refused: err.message });
      } finally { settled.delete(next.clientId); }
    }
  } finally { sending = false; tell(); }
}

export function startOutbox() {
  if (started) return;
  started = true;
  window.addEventListener("online", () => flush());
  window.addEventListener("storage", (e) => { if (e.key === KEY) tell(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  pb.authStore.onChange(() => again(300));
  flush();
}

/**
 * Save an entry and try to send it. Resolves with { result } or { refused } when the server answers within waitMs, else with
 * { waiting: true }: it is on the phone and goes out later. Throws only when the phone cannot store it.
 */
export function enter(entry, waitMs = 4000) {
  change((all) => [...all, entry]);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ waiting: true }), waitMs);
    settled.set(entry.clientId, (r) => { clearTimeout(t); resolve(r); });
    flush().then(() => {
      if (read().some((e) => e.clientId === entry.clientId && !e.refused) && (problem === "offline" || problem === "signin")) { clearTimeout(t); settled.delete(entry.clientId); resolve({ waiting: true }); }
    });
  });
}

export const discard = (clientId) => change((all) => all.filter((e) => e.clientId !== clientId));
export const isWaiting = (clientId) => read().some((e) => e.clientId === clientId);

/** { entries, problem }: what is still on this phone, and why. */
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
