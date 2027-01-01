import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, Megaphone } from "lucide-react";
import { db } from "@/api/ecs";
import { RichView } from "@/components/RichView";
import { notRead } from "@/lib/bulletins";
import { useOutbox } from "@/lib/outbox";
import { enterOther } from "@/lib/sightings";
import { steady } from "@/lib/steady";

/** On the pages without a sidebar: bulletins that this station did not acknowledge yet, to read and ACK right there. */
export default function BulletinBar({ eventId, stationId, callsign, className = "" }) {
  const [d, setD] = useState({ list: [], acks: [], stations: [] }), [open, setOpen] = useState(""), [note, setNote] = useState(""), { entries } = useOutbox();
  useEffect(() => {
    let gone = false;
    const E = { event_id: eventId };
    const load = () => Promise.all([db.bulletins.filter(E, "-created_date"), db.bulletinAcks.filter(E), db.aideStations.filter(E)]).then(([list, acks, stations]) => { if (!gone) setD({ list, acks, stations }); }).catch(() => { /* no connection: what is there stays */ });
    load();
    const refresh = steady(load), offs = [db.bulletins, db.bulletinAcks].map((c) => c.subscribe(refresh)), each = setInterval(load, 60000);
    return () => { gone = true; refresh.stop(); clearInterval(each); offs.forEach((f) => f()); };
  }, [eventId]);
  const sent = entries.filter((e) => e.kind === "ack" && e.eventId === eventId && !e.refused).map((e) => ({ bulletin_id: e.data.bulletinId, station_id: e.data.stationId }));
  const list = notRead(d.list, [...d.acks, ...sent], stationId, d.stations), station = d.stations.find((s) => s.id === stationId);
  if (!list.length) return null;
  const ack = async (b) => {
    const r = await enterOther("ack", eventId, { bulletinId: b.id, stationId, how: "device", label: b.message_number ? `#${b.message_number}` : `"${b.subject}"`, station_name: station.name }, callsign || "");
    setNote(r.refused ? `Not saved. ${r.refused}` : ""); setOpen("");
  };
  return (
    <div data-bulletin-bar className={`rounded-xl border border-red-500/40 bg-red-500/10 divide-y divide-red-500/20 ${className}`}>
      {list.map((b) => {
        const on = open === b.id, Arrow = on ? ChevronDown : ChevronRight;
        return (
          <div key={b.id}>
            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? "" : b.id)} className="w-full flex items-center gap-2 px-3 py-3 text-left text-sm text-white">
              <span className="new-dot w-2.5 h-2.5 rounded-full bg-red-500 flex-shrink-0" /><Megaphone className="w-4 h-4 text-red-400 flex-shrink-0" />
              <span className="flex-1 min-w-0 break-words"><b>New bulletin{b.message_number ? ` #${b.message_number}` : ""}:</b> {b.subject}{["Priority", "Emergency"].includes(b.priority) ? ` (${b.priority})` : ""}</span><Arrow className="w-4 h-4 text-gray-400 flex-shrink-0" />
            </button>
            {on && <div className="px-3 pb-3 space-y-3">
              <div className="rounded-lg border border-gray-800 bg-gray-950 p-3"><RichView html={b.message} empty="No text." /></div>
              <button type="button" data-ack onClick={() => ack(b)} className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold bg-emerald-500 hover:bg-emerald-400 text-gray-950"><Check className="w-4 h-4" /> ACK for {station.name}</button>
            </div>}
          </div>);
      })}
      {note && <p role="alert" className="px-3 py-2 text-sm text-red-400">{note}</p>}
    </div>);
}
