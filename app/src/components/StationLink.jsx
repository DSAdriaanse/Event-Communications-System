import { useEffect, useState } from "react";
import { Radio, Wifi, WifiOff } from "lucide-react";
import { stationLinks } from "@/api/ecs";
import { onResync, useOffline } from "@/api/live";
import { linkOf } from "@/lib/stationLink";
import { duration } from "@/lib/watch";

/** { now (ms), stations: { id: as from the server } } of an event, kept up to date. null while this device itself has no connection. */
export function useLinks(eventId) {
  const [got, setGot] = useState(null), offline = useOffline();
  const [, tick] = useState(0);
  useEffect(() => {
    setGot(null);
    if (!eventId) return;
    let gone = false;
    const load = () => stationLinks(eventId).then((r) => { if (!gone) setGot({ stations: r.stations, ahead: Date.parse(r.now) - Date.now() }); }).catch(() => {});
    load();
    const i = setInterval(load, 30000), j = setInterval(() => tick((n) => n + 1), 15000), off = onResync(load);
    return () => { gone = true; clearInterval(i); clearInterval(j); off(); };
  }, [eventId]);
  if (!got || offline) return null;
  return { now: Date.now() + got.ahead, stations: got.stations };
}
/** { station id: see linkOf } */
export function useStationLinks(eventId) {
  const got = useLinks(eventId);
  return got && Object.fromEntries(Object.entries(got.stations).map(([id, l]) => [id, linkOf(l, got.now)]));
}

const LOOK = { online: [Wifi, "text-emerald-400"], radio: [Radio, "text-cyan-300"], offline: [WifiOff, "text-amber-400"] };
export default function StationLink({ link, now = Date.now() }) {
  if (!link) return <span data-link="none" className="text-xs text-gray-600 whitespace-nowrap">No contact yet</span>;
  const [Icon, color] = LOOK[link.is], ago = Math.max(0, now - link.since);
  const text = link.is === "online" ? "Online" : link.is === "radio" ? "Radio" : `Offline for ${duration(ago)}`;
  return (
    <span data-link={link.is} title={{ online: "A device at this station is connected", radio: "Not connected. Net control last wrote something down for this station then", offline: "No device at this station is connected. A phone with its screen off counts as offline too" }[link.is]} className="text-xs whitespace-nowrap">
      <span className={`inline-flex items-center gap-1 font-semibold ${color}`}><Icon className="w-3 h-3" /> {text}</span>
      {link.is === "radio" && <span className="block text-gray-500">heard {ago < 60000 ? "just now" : `${duration(ago)} ago`}</span>}
      {link.is !== "radio" && link.by && <span className="block text-gray-500">{link.by}</span>}
    </span>
  );
}
