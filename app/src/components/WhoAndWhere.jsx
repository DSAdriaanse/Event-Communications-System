import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { db, fetchPrefix } from "@/api/ecs";
import { loadPhone, savePhone } from "@/lib/phone";
import { preparePrefix } from "@/lib/relay";
import { steady } from "@/lib/steady";
import { keepStations, setWho, stationIn, useWho } from "@/lib/who";

const field = "w-full bg-gray-800 border border-cyan-500/40 rounded-md px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-500";

/** "Operator: K6DSA (edit)" and "Station: Casa Blanca (edit)" in the sidebar. */
export default function WhoAndWhere({ eventId, className = "px-3" }) {
  const me = useWho();
  const [lists, setLists] = useState({ stations: [], operators: [] });
  const [edit, setEdit] = useState("");
  useEffect(() => {
    let gone = false;
    const load = () => Promise.all([db.aideStations.filter({ event_id: eventId }), db.operators.filter({ event_id: eventId })]).then(([stations, operators]) => { if (!gone) { setLists({ stations, operators }); keepStations(eventId, stations); } }).catch(() => {});
    load();
    const refresh = steady(load), offs = [db.aideStations.subscribe(refresh), db.operators.subscribe(refresh)];
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [eventId]);

  const station = stationIn(lists.stations, me);
  const change = (v) => {
    setWho(v);
    // the volunteer page, when it is opened without a connection, goes by what is kept for it
    const p = loadPhone();
    if (p?.eventId === eventId) savePhone({ ...p, token: undefined, ...(v.station !== undefined ? { stationId: v.station?.id || null, stationName: v.station?.name || null } : { callsign: v.callsign || null }) }, p.token);
    if (v.station) preparePrefix(eventId, v.station, fetchPrefix);
    setEdit("");
  };
  const row = (key, label, value, input) => (
    <div data-who={key} className="text-xs">
      {edit === key ? <label className="block space-y-1"><span className="text-gray-500">{label}</span>{input}</label> : (
        <button type="button" onClick={() => setEdit(key)} aria-label={`Change ${label.toLowerCase()}`} className="group w-full flex items-center gap-1.5 py-1 text-left">
          <span className="text-gray-500">{label}:</span>
          <span className={`truncate font-semibold ${value ? "text-cyan-300" : "text-gray-500"}`}>{value || "not set"}</span>
          <Pencil className="ml-auto w-3 h-3 flex-shrink-0 text-gray-500 group-hover:text-white" />
        </button>)}
    </div>
  );
  const call = <input name="who-callsign" aria-label="Operator callsign" list="who-callsigns" autoFocus autoComplete="off" maxLength={40} defaultValue={me.callsign} placeholder="Callsign" className={field}
    onBlur={(e) => change({ callsign: e.target.value.trim().toUpperCase() })} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = me.callsign; e.target.blur(); } }} />;
  const place = <select aria-label="Station of this device" autoFocus value={station?.id || ""} className={field} onBlur={() => setEdit("")} onChange={(e) => change({ station: lists.stations.find((s) => s.id === e.target.value) || null })}>
    <option value="">No station</option>{lists.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>;
  return (
    <div className={`${className} py-1.5 border-b border-gray-800`}>
      {row("operator", "Operator", me.callsign, call)}
      {row("station", "Station", station?.name, place)}
      <datalist id="who-callsigns">{lists.operators.map((o) => <option key={o.id} value={o.callsign}>{o.full_name}</option>)}</datalist>
    </div>
  );
}
