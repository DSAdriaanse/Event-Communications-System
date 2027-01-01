// Who is at this device, and at which station: asked at sign-in, and shown in the sidebar, where it can be changed at any time.
// It goes with what is entered here. It is a label, not a sign-in: it gives no rights.
import { useEffect, useRef, useSyncExternalStore } from "react";

const CALL = ["ecs_callsign", "ecs_nco_callsign"], ID = "ecs_station_id", NAME = "ecs_station_name", LAST = "ecs_bib_station", FROM = "ecs_from";
const read = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } };

const watchers = new Set();
let held = { callsign: "", stationId: "", stationName: "" };
/** { callsign, stationId, stationName }, each "" when it is not set. */
export function who() {
  const v = { callsign: read("ecs_nco_callsign") || read("ecs_callsign"), stationId: read(ID), stationName: read(NAME) };
  if (Object.keys(v).some((k) => v[k] !== held[k])) held = v;
  return held;
}
/** Change one or both: { callsign, station }. station: its record, or null for none. */
export function setWho({ callsign, station }) {
  const before = who();
  if (callsign !== undefined) CALL.forEach((k) => write(k, callsign.trim().toUpperCase()));
  if (station !== undefined) { write(ID, station?.id); write(NAME, station?.name); write(LAST, station?.id); }
  if (who() === before) return;
  write(FROM, who().stationName || who().callsign);          // who a log message is from, until somebody chooses otherwise there
  watchers.forEach((f) => f());
}
const watch = (f) => {
  const other = (e) => { if (!e.key || [...CALL, ID, NAME].includes(e.key)) f(); };       // another tab
  watchers.add(f); window.addEventListener("storage", other);
  return () => { watchers.delete(f); window.removeEventListener("storage", other); };
};
export const onWho = watch;
export const useWho = () => useSyncExternalStore(watch, who);

/** Calls fn(who, before) when it changes while a page is open, not when the page opens. */
export function useWhoChange(fn) {
  const v = useWho(), last = useRef(v), call = useRef(fn);
  call.current = fn;
  useEffect(() => { const before = last.current; if (before !== v) { last.current = v; call.current(v, before); } }, [v]);
}

// The sidebar loads an event's stations when somebody signs in. A page that is opened later, without a connection or a copy, uses them too.
let known = { eventId: "", stations: [], operators: [] };
export const keepStations = (eventId, stations, operators) => { known = { eventId, stations, operators }; };
export const knownOperators = (eventId) => (known.eventId === eventId ? known.operators : []);
export const knownStations = (eventId) => (known.eventId === eventId ? known.stations : []);

/** The station of this device in a list of an event's stations. By name too: that is all that older sign-ins kept. */
export const stationIn = (stations, v) => stations.find((s) => s.id === v.stationId) || stations.find((s) => v.stationName && s.name === v.stationName) || null;
