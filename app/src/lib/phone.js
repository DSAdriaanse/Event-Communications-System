// What a device takes along, so that somebody at a station can go on when ECS is opened again without a connection: who they are
// (one event, one station) and the lists the volunteer page needs. The rest of ECS: api/copy.js.
//
// The sign-in of an event is kept too, until they leave, sign out or the PIN changes. An admin's is not: an admin can enter things
// offline, and signs in again to send them.
import { pb } from "@/api/pb";
import { copyInfo } from "@/api/copy";
import { fetchRows } from "@/api/ecs";

const KEY = "ecs_phone", CACHE = "ecs-data", FILE = "/phone-data";

const userOf = (token) => { try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).id || ""; } catch { return ""; } };

/** { eventId, eventName, stationId, stationName, callsign, token? } or null */
export function loadPhone() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return v?.eventId ? v : null; } catch { return null; }
}
export function savePhone(session, token = "") {
  try { localStorage.setItem(KEY, JSON.stringify({ ...session, token })); } catch { return; }
  navigator.storage?.persist?.().catch(() => {});        // ask the browser not to clean this up
}
export function dropPhone() {
  try { localStorage.removeItem(KEY); } catch { /* nothing there */ }
  if (typeof caches !== "undefined") caches.delete(CACHE).catch(() => {});
}

/** Sign in again with what was kept. False when this device has no sign-in for it. */
export function resumeToken(p) {
  if (pb.authStore.token) return true;
  if (!p?.token) return false;
  pb.authStore.save(p.token, null);
  return true;
}

// Keep the renewed sign-in; forget everything when that sign-in ends.
let user = userOf(pb.authStore.token || "");
pb.authStore.onChange((token) => {
  const p = loadPhone(), mine = p?.token ? userOf(p.token) : "";
  if (token) { user = userOf(token); if (mine && mine === user && token !== p.token) savePhone(p, token); }
  else { if (mine && mine === user) dropPhone(); user = ""; }
});

const pick = (rows, fields) => rows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f]])));
const FIELDS = {
  operators: ["id", "callsign", "full_name"],
  participants: ["id", "event_id", "bib_number", "runner_name", "status", "race_id", "current_location_name", "current_location_station_id", "last_sighting_type", "last_update_date"],
};

/** The lists of one event, for the volunteer page: { event, stations, operators, participants, races }. */
export async function fetchPhoneData(eventId) {
  const E = { event_id: eventId };
  const [[event], stations, operators, participants, races] = await Promise.all([fetchRows("events", { id: eventId }), fetchRows("aide_stations", E), fetchRows("operators", E), fetchRows("participants", E), fetchRows("races", E, "sort_order")]);
  return { event, stations, operators, participants, races };
}
/** The same out of a copy of the whole event (api/copy.js). */
export const phoneData = (t) => ({ event: t.events[0], stations: t.aide_stations, operators: t.operators, participants: t.participants, races: t.races });
/** Keep them on this device. Resolves to whether that worked. */
export async function keepPhoneData(eventId, d) {
  if (typeof caches === "undefined" || !d.event) return false;       // needs https
  const { discussion, conops_comms, ...event } = d.event;
  const body = JSON.stringify({ eventId, at: new Date().toISOString(), event, stations: d.stations, races: d.races, operators: pick(d.operators, FIELDS.operators), participants: pick(d.participants, FIELDS.participants) });
  try { await (await caches.open(CACHE)).put(FILE, new Response(body, { headers: { "content-type": "application/json" } })); return true; } catch { return false; }
}
export async function readPhoneData(eventId) {
  if (typeof caches === "undefined") return null;
  try { const d = await (await (await caches.open(CACHE)).match(FILE))?.json(); return d?.eventId === eventId ? d : null; } catch { return null; }
}

/** Can ECS be opened here without a connection? Program and lists are both stored. all: every page, not only the volunteer page. */
export async function readyForOffline(eventId, all) {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return false;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  return !!reg?.active && (all ? copyInfo()?.eventId === eventId : !!(await readPhoneData(eventId)));
}

export function startOfflineCopy() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((e) => console.warn("ECS cannot be stored on this device", e));
}
