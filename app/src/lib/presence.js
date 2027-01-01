// Tells the server every minute that this device is connected at its station, for the Positions page.
import { stationHere } from "@/api/ecs";
import { onLive, onResync } from "@/api/live";
import { worksOffline } from "@/api/workOffline";
import { pb } from "@/api/pb";
import { loadPhone } from "@/lib/phone";
import { BEAT_MS } from "@/lib/stationLink";
import { onWho, who } from "@/lib/who";

// how often the connection was lost in the last hour. Not when somebody chose to work offline, or the screen was off.
let lost = [];
const drops = () => { lost = lost.filter((t) => Date.now() - t < 3600e3); return lost.length; };

const say = () => {
  const me = who(), phone = window.location.pathname === "/VolunteerMobile" ? loadPhone() : null, stationId = phone?.stationId || me.stationId;
  let eventId = phone?.eventId;
  try { eventId ||= localStorage.getItem("activeEventId"); } catch { /* private mode */ }
  if (pb.authStore.isValid && stationId && eventId) stationHere({ eventId, stationId, callsign: phone?.callsign || me.callsign, drops: drops() }).catch(() => {});
};
export function startPresence() {
  let t = null;
  const soon = () => { clearTimeout(t); t = setTimeout(say, 1500); };
  soon();
  setInterval(say, BEAT_MS);
  onLive((live) => { if (!live && !worksOffline() && !document.hidden) lost.push(Date.now()); });
  onResync(soon); onWho(soon); pb.authStore.onChange((token) => { if (token) soon(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) soon(); });
}
