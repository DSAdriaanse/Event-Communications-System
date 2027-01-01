import { useEffect, useState, useSyncExternalStore } from "react";
import { useLive } from "@/api/live";
import { useWorkOffline } from "@/api/workOffline";

// Net control's link to the main server: since when it is gone, and where net control can go on. Remembered on the device, because both are
// needed when the server cannot be asked, also after the page was opened again.
const SINCE = "ecs_link_lost", WHERE = "ecs_local_backup";
const read = (store, k) => { try { return JSON.parse(store.getItem(k)); } catch { return null; } };
const write = (store, k, v) => { try { if (v === null) store.removeItem(k); else store.setItem(k, JSON.stringify(v)); } catch { /* full, or not allowed */ } };

/** { address: [urls], ask: minutes } of the backup server for this event, as the main server last said. */
export const backupOf = (eventId) => (read(localStorage, WHERE) || {})[eventId] || null;
export function rememberBackup(eventId, net) { write(localStorage, WHERE, { ...read(localStorage, WHERE), [eventId]: { address: net.address || [], ask: net.ask || 3 } }); }

let since = 0;
const watchers = new Set();
const put = (v) => { if (v === since) return; since = v; write(sessionStorage, SINCE, v || null); watchers.forEach((f) => f()); };
/** Since when net control's link is gone (ms), or 0. Kept up by useLinkWatch. */
export const useLinkLost = () => useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => since);

/** on: this device is net control for an event that has a backup server. Not while somebody chose to work offline. */
export function useLinkWatch(on) {
  const live = useLive(), chosen = useWorkOffline();
  useEffect(() => {
    if (!on || live || chosen) {
      put(0);
      // a page that was just opened takes the server to be there until it has asked: only then is the time from before over
      const t = setTimeout(() => write(sessionStorage, SINCE, null), 30000);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => put(since || read(sessionStorage, SINCE) || Date.now() - 2000), 2000);          // not for blips, as the red bar
    return () => clearTimeout(t);
  }, [on, live, chosen]);
  useEffect(() => () => { since = 0; watchers.forEach((f) => f()); }, []);
}

/** Every second while on. */
export function useSecond(on) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return now;
}
