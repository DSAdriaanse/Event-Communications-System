// Tells the server every minute that this device is connected at its station, for the Positions page.
import { stationHere } from "@/api/ecs";
import { onResync } from "@/api/live";
import { pb } from "@/api/pb";
import { loadPhone } from "@/lib/phone";
import { BEAT_MS } from "@/lib/stationLink";
import { onWho, who } from "@/lib/who";

const say = () => {
  const me = who(), phone = window.location.pathname === "/VolunteerMobile" ? loadPhone() : null, stationId = phone?.stationId || me.stationId;
  let eventId = phone?.eventId;
  try { eventId ||= localStorage.getItem("activeEventId"); } catch { /* private mode */ }
  if (pb.authStore.isValid && stationId && eventId) stationHere({ eventId, stationId, callsign: phone?.callsign || me.callsign }).catch(() => {});
};
export function startPresence() {
  let t = null;
  const soon = () => { clearTimeout(t); t = setTimeout(say, 1500); };
  soon();
  setInterval(say, BEAT_MS);
  onResync(soon); onWho(soon); pb.authStore.onChange((token) => { if (token) soon(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) soon(); });
}
