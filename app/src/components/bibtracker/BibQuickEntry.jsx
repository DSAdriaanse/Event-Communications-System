import { useState, useRef } from "react";
import { Zap, MapPin, XCircle, CheckCircle, Clock, LogIn, LogOut, MessageSquare } from "lucide-react";
import SightingResult from "@/components/bibtracker/SightingResult";
import { fromEventLocalInput, getTzAbbr } from "@/lib/eventTime";
import Outbox from "@/components/bibtracker/Outbox";
import { useOutbox } from "@/lib/outbox";
import { knownStations, useWho, useWhoChange } from "@/lib/who";
import { tracksInOut, usualType, useSightings, withWaiting } from "@/lib/sightings";

/** Bib + Enter. Logs a sighting at the chosen station, now or at a typed time. */
export default function BibQuickEntry({ event, stations: loaded, participants, onSaved }) {
  // opened without a connection and without a copy, the page has no list: use the sidebar's, or the entry would lose its station
  const stations = loaded.length ? loaded : knownStations(event.id);
  const [bibInput, setBibInput] = useState("");
  const [selectedStation, setSelectedStation] = useState(localStorage.getItem("ecs_bib_station") || "");
  const me = useWho();
  useWhoChange((w, old) => { if (w.stationId !== old.stationId) setSelectedStation(w.stationId); });
  const [comment, setComment] = useState("");
  const [time, setTime] = useState("");
  const bibRef = useRef(null);
  const entry = useSightings(event.id);
  const submitting = entry.busy;
  const tz = event.timezone || "America/Phoenix";
  const inOut = tracksInOut(event);

  const matched = participants.find(p => p.bib_number.toUpperCase() === bibInput.trim().toUpperCase());
  const station = stations.some(s => s.id === selectedStation) ? selectedStation : "";
  const { entries } = useOutbox();
  const usual = usualType(event, withWaiting(matched, bibInput, entries, event.id), station);

  const submit = async (type) => {
    if (await entry.submit({ bib: bibInput, type, stationId: station, stationName: stations.find(s => s.id === station)?.name, comment, at: time ? fromEventLocalInput(time, tz) : undefined })) {
      setBibInput("");
      setComment("");
      onSaved();
    }
    bibRef.current?.focus();
  };
  const off = !bibInput.trim() || submitting;
  const button = "flex items-center justify-center gap-1 sm:gap-1.5 px-1 sm:px-3 py-2.5 sm:py-2 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-lg text-sm transition-all";

  return (
    <div className="bg-gray-900 border border-cyan-500/20 rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2 mb-1">
        <Zap className="w-4 h-4 text-cyan-400" />
        <span className="text-sm font-semibold text-cyan-400 uppercase tracking-wider">Quick Update</span>
      </div>

      <div className="flex gap-3 items-start flex-wrap">
        {/* Bib # */}
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500">Bib #</label>
          <input
            ref={bibRef}
            value={bibInput}
            onChange={e => { setBibInput(e.target.value); }}
            onKeyDown={e => { if (e.key === "Enter") submit(usual); }}
            placeholder="e.g. 42"
            className="w-28 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-cyan-500/50"
          />
          {matched && (
            <span className="text-xs text-cyan-300 font-medium">{matched.runner_name}</span>
          )}
          {bibInput.trim() && !matched && (
            <span className="text-xs text-amber-400 italic">New bib</span>
          )}
        </div>

        {/* Station */}
        <div className="flex flex-col gap-1 flex-1 min-w-[160px]">
          <label className="text-xs text-gray-500 flex items-center gap-1"><MapPin className="w-3 h-3" /> Station</label>
          <select
            value={station}
            onChange={e => { localStorage.setItem("ecs_bib_station", e.target.value); setSelectedStation(e.target.value); }}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50"
          >
            <option value="">— Select station —</option>
            {stations.filter(s => s.status !== "Closed").map(s => (
              <option key={s.id} value={s.id}>{s.station_id} – {s.name}</option>
            ))}
          </select>
        </div>

        {/* Comment */}
        <div className="flex flex-col gap-1 flex-1 min-w-[140px]">
          <label className="text-xs text-gray-500 flex items-center gap-1"><MessageSquare className="w-3 h-3" /> Comment (optional)</label>
          <input
            value={comment}
            onChange={e => setComment(e.target.value)}
            placeholder="e.g. limping, needs water"
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50"
          />
        </div>

        {/* Time, for entries that come in later by radio or on paper */}
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500 flex items-center gap-1"><Clock className="w-3 h-3" /> Time ({getTzAbbr(tz)}), empty = now</label>
          <div className="flex items-center gap-2">
            <input type="datetime-local" aria-label="Time" value={time} onChange={e => setTime(e.target.value)}
              className={`bg-gray-800 border rounded-lg px-3 py-2 text-sm text-white focus:outline-none ${time ? "border-amber-500/60" : "border-gray-700"}`} />
            {time && <button onClick={() => setTime("")} className="text-xs text-amber-400 hover:text-white">Now</button>}
          </div>
        </div>

        {/* Buttons */}
        <div className="flex flex-col gap-1 w-full sm:w-auto">
          <label className="text-xs text-gray-500">Action (Enter = {usual})</label>
          <div className={`grid ${inOut ? "grid-cols-5" : "grid-cols-4"} gap-2 sm:flex`}>
            {inOut ? <>
              <button onClick={() => submit("In")} disabled={off || !station} className={`${button} bg-emerald-600 hover:bg-emerald-500 ${usual === "In" ? "ring-2 ring-white/60" : ""}`}><LogIn className="w-3.5 h-3.5" /> In</button>
              <button onClick={() => submit("Out")} disabled={off || !station} className={`${button} bg-blue-600 hover:bg-blue-500 ${usual === "Out" ? "ring-2 ring-white/60" : ""}`}><LogOut className="w-3.5 h-3.5" /> Out</button>
            </> : <button onClick={() => submit("Seen")} disabled={off} className={`${button} bg-emerald-600 hover:bg-emerald-500`}><MapPin className="w-3.5 h-3.5" /> Seen</button>}
            <button onClick={() => submit("DNF")} disabled={off} className={`${button} bg-red-600 hover:bg-red-500`}><XCircle className="hidden sm:block w-3.5 h-3.5" /> DNF</button>
            <button onClick={() => submit("DNS")} disabled={off} className={`${button} bg-amber-600 hover:bg-amber-500`}><XCircle className="hidden sm:block w-3.5 h-3.5" /> DNS</button>
            <button onClick={() => submit("Completed")} disabled={off} className={`${button} bg-cyan-600 hover:bg-cyan-500`}><CheckCircle className="hidden sm:block w-3.5 h-3.5" /> Finish</button>
          </div>
        </div>
      </div>

      {inOut && !station && <p className="text-xs text-amber-400">Choose a station to log in and out times.</p>}
      <Outbox tz={tz} event={event} stations={stations} sheet={!!me.stationName} />
      <SightingResult entry={entry} tz={tz} onUndone={onSaved} />
    </div>
  );
}
