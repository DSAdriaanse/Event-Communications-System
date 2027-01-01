import { useAuth } from "@/components/PinGate";
import { setMode, useMode } from "@/lib/mode";
import { MODES } from "@/lib/modules";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil } from "lucide-react";
import { db, fetchPrefix } from "@/api/ecs";
import { loadPhone, savePhone } from "@/lib/phone";
import { preparePrefix } from "@/lib/relay";
import { steady } from "@/lib/steady";
import { keepStations, setWho, stationIn, useWho } from "@/lib/who";

const OTHER = "*";
const field = "w-full bg-gray-800 border border-cyan-500/40 rounded-md px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-500";

/** "Operator: TEST100 (edit)", "Station: Casa Blanca (edit)" and the mode in the sidebar. */
export default function WhoAndWhere({ eventId, className = "px-3" }) {
  const me = useWho();
  const [lists, setLists] = useState({ stations: [], operators: [] });
  const [edit, setEdit] = useState("");
  const { isAdmin } = useAuth(), mode = useMode();
  useEffect(() => {
    let gone = false;
    const load = () => Promise.all([db.aideStations.filter({ event_id: eventId }), db.operators.filter({ event_id: eventId })]).then(([stations, operators]) => { if (!gone) { setLists({ stations, operators }); keepStations(eventId, stations, operators); } }).catch(() => {});
    load();
    const refresh = steady(load), offs = [db.aideStations.subscribe(refresh), db.operators.subscribe(refresh)];
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [eventId]);

  const station = stationIn(lists.stations, me), typing = edit === "typing" || (edit === "operator" && !lists.operators.length);
  const change = (v) => {
    setWho(v);
    const own = v.callsign && lists.operators.find((o) => o.callsign.trim().toUpperCase() === v.callsign.trim().toUpperCase())?.default_mode;
    if (own && !isAdmin) setMode(own);
    // the volunteer page, when it is opened without a connection, goes by what is kept for it
    const p = loadPhone();
    if (p?.eventId === eventId) savePhone({ ...p, token: undefined, ...(v.station !== undefined ? { stationId: v.station?.id || null, stationName: v.station?.name || null } : { callsign: v.callsign || null }) }, p.token);
    if (v.station) preparePrefix(eventId, v.station, fetchPrefix);
    setEdit("");
  };
  const row = (key, label, value, input, warn) => (
    <div data-who={key} className="text-xs">
      {edit === key || (key === "operator" && edit === "typing") ? <label className="block space-y-1"><span className="text-gray-500">{label}</span>{input}</label> : (
        <button type="button" onClick={() => setEdit(key)} aria-label={`Change ${label.toLowerCase()}`} className="group w-full flex items-center gap-1.5 py-1 text-left">
          <span className="text-gray-500">{label}:</span>
          <span className={`truncate font-semibold ${warn ? "text-amber-400" : value ? "text-cyan-300" : "text-gray-500"}`}>{value || "not set"}</span>
          <Pencil className="ml-auto w-3 h-3 flex-shrink-0 text-gray-500 group-hover:text-white" />
        </button>)}
      {warn}
    </div>
  );
  const known = lists.operators.find((o) => o.callsign.trim().toUpperCase() === me.callsign), stranger = !!me.callsign && lists.operators.length > 0 && !known;
  // from the list, as at sign-in. Somebody who stands in at the last minute can still be typed, and is marked until they are on the list
  const call = typing
    ? <input aria-label="Operator callsign" autoFocus autoComplete="off" maxLength={40} defaultValue={known ? "" : me.callsign} placeholder="Callsign" className={field}
      onBlur={(e) => { const v = e.target.value.trim().toUpperCase(); if (v) change({ callsign: v }); else setEdit(""); }} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = ""; e.target.blur(); } }} />
    : <select aria-label="Operator callsign" autoFocus value={known?.callsign || me.callsign} className={field} onBlur={() => setEdit("")} onChange={(e) => { if (e.target.value === OTHER) setEdit("typing"); else change({ callsign: e.target.value }); }}>
      <option value="">No operator</option>{lists.operators.map((o) => <option key={o.id} value={o.callsign}>{o.callsign}{o.full_name ? ` - ${o.full_name}` : ""}</option>)}{stranger && <option value={me.callsign}>{me.callsign} (not on the list)</option>}<option value={OTHER}>Someone else...</option></select>;
  const place = <select aria-label="Station of this device" autoFocus value={station?.id || ""} className={field} onBlur={() => setEdit("")} onChange={(e) => change({ station: lists.stations.find((s) => s.id === e.target.value) || null })}>
    <option value="">No station</option>{lists.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>;
  return (
    <div className={`${className} py-1.5 border-b border-gray-800`}>
      {row("operator", "Operator", me.callsign, call, stranger && !typing && edit !== "operator" && <p data-stranger className="pb-1 text-[11px] text-amber-400">Not on this event's <Link to="/Operators" className="underline">Personnel</Link> list</p>)}
      {row("station", "Station", station?.name, place)}
      <label data-who="mode" className="flex items-center gap-1.5 py-1 text-xs"><span className="text-gray-500">Mode:</span>
        <select aria-label="Mode" value={mode} onChange={(e) => setMode(e.target.value, isAdmin)} className={`${field} flex-1 min-w-0 font-semibold`}>
          {isAdmin && <option value="">Admin</option>}{MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select></label>
    </div>
  );
}
