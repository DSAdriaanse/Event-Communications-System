import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { db } from "@/api/ecs";
import { guessCourse, joinTracks, lineTracks, missingStations, stationFromWaypoint, stopsAlong } from "@/lib/draftCourse";

const input = "bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const NEAR = [0.1, 0.25, 0.5, 1];

/** Pick tracks from an uploaded GPX/KML and get the stops along them. Nothing is saved but new positions, if asked for. */
export default function DraftCourse({ eventId, stations, hasStops, onClose, onDraft }) {
  const [overlays, setOverlays] = useState(null);
  const [ovId, setOvId] = useState("");
  const [picked, setPicked] = useState([]);
  const [reverse, setReverse] = useState(false);
  const [near, setNear] = useState(0.25);
  const [add, setAdd] = useState({});            // waypoint name -> true/false where it differs from the suggestion
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    db.eventOverlays.filter({ event_id: eventId }).then((list) => {
      const usable = list.filter((o) => lineTracks(o).length);
      setOverlays(usable);
      if (usable[0]) setOvId(usable[0].id);
    }).catch(() => { setOverlays([]); setError("Could not load the map overlays."); });
  }, [eventId]);

  const overlay = overlays?.find((o) => o.id === ovId);
  const tracks = useMemo(() => lineTracks(overlay), [overlay]);
  const guess = useMemo(() => guessCourse(tracks), [tracks]);
  const listed = useMemo(() => [...guess.map((k) => tracks.find((t) => t.key === k)), ...tracks.filter((t) => !guess.includes(t.key))], [tracks, guess]);   // the likely course first
  useEffect(() => { setPicked(guess); setAdd({}); }, [guess]);
  const chosen = useMemo(() => tracks.filter((t) => picked.includes(t.key)), [tracks, picked]);
  const line = useMemo(() => (chosen.length ? joinTracks(chosen, reverse) : null), [chosen, reverse]);
  const missing = useMemo(() => (line ? missingStations(line, chosen, overlay, stations, near) : []), [line, chosen, overlay, stations, near]);
  const isOn = (w) => add[w.name] ?? w.suggested;
  const adding = missing.filter(isOn);
  const stops = useMemo(() => {
    if (!line) return [];
    return stopsAlong(line, [...stations, ...adding.map((w) => ({ ...stationFromWaypoint(w), draft: w }))], near);
  }, [line, stations, adding.map((w) => w.name).join("|"), near]);   // eslint-disable-line react-hooks/exhaustive-deps
  const shown = missing.filter((w) => w.name.toLowerCase().includes(filter.trim().toLowerCase()));

  const apply = async () => {
    setBusy(true); setError("");
    const ids = new Map();
    try {
      let order = stations.reduce((m, s) => Math.max(m, s.sort_order ?? 0), -1);
      for (const w of adding) ids.set(w, (await db.aideStations.create({ ...stationFromWaypoint(w), event_id: eventId, sort_order: ++order })).id);
    } catch (e) {
      setError(`${ids.size ? `${ids.size} positions were added, then it stopped: ` : ""}${e?.message || "could not add the positions."} Try again; what was added is recognized.`);
      setBusy(false);
      return;
    }
    let last = 0;
    onDraft(stops.map((s) => {
      last = Math.max(last, Math.round(s.mile * 10) / 10);
      return { station_id: s.station.draft ? ids.get(s.station.draft) : s.station.id, mile: last, cutoff: "" };
    }), ids.size);
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
      <div data-draft className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <h2 className="text-lg font-semibold text-white">Draft a course from a track</h2>
          <button onClick={onClose} title="Close" className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5 space-y-5 overflow-y-auto text-sm text-gray-300">
          {overlays && !overlays.length && !error && <p className="text-gray-400">No GPX or KML track in this event yet. Upload one on the Event Map, then come back.</p>}
          {overlays?.length > 1 && <label className="flex items-center gap-2">File <select aria-label="File" value={ovId} onChange={(e) => setOvId(e.target.value)} className={input}>{overlays.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
          {tracks.length > 0 && (
            <>
              <div>
                <div className="flex items-baseline justify-between mb-1.5"><p className="font-semibold text-white">Tracks that make up the course</p><p className="text-xs text-gray-500" data-draft-total>{chosen.length} of {tracks.length} · {line ? line.total.toFixed(1) : 0} mi</p></div>
                <div className="max-h-44 overflow-y-auto border border-gray-800 rounded-lg divide-y divide-gray-800/70">
                  {listed.map((t) => (
                    <label key={t.key} className="flex items-center gap-2.5 px-3 py-1.5 cursor-pointer hover:bg-gray-800/50">
                      <input type="checkbox" checked={picked.includes(t.key)} onChange={() => setPicked((p) => (p.includes(t.key) ? p.filter((k) => k !== t.key) : [...p, t.key]))} className="accent-cyan-500" />
                      <span className="flex-1 truncate" title={t.name}>{t.name}</span><span className="text-xs text-gray-500">{t.miles.toFixed(1)} mi</span>
                    </label>
                  ))}
                </div>
                {line?.gaps.length > 0 && <p className="text-xs text-amber-400 mt-1.5">{line.gaps.length === 1 ? `There is a gap of ${line.gaps[0].miles.toFixed(1)} mi after "${line.gaps[0].after}".` : `These tracks have ${line.gaps.length} gaps between them.`} Miles in gaps are not counted.</p>}
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} className="accent-cyan-500" /> Run it the other way</label>
                <label className="flex items-center gap-2">Station counts when the track passes within <select aria-label="Distance" value={near} onChange={(e) => setNear(+e.target.value)} className={input}>{NEAR.map((n) => <option key={n} value={n}>{n} mi</option>)}</select></label>
              </div>
              {missing.length > 0 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <p className="font-semibold text-white">Add as positions <span className="font-normal text-xs text-gray-500">({adding.length} of {missing.length} waypoints on the course)</span></p>
                    <div className="flex items-center gap-3 text-xs">
                      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" className={`${input} py-1 w-28 text-xs`} />
                      <button onClick={() => setAdd((a) => ({ ...a, ...Object.fromEntries(shown.map((w) => [w.name, true])) }))} className="underline">All{filter ? " shown" : ""}</button>
                      <button onClick={() => setAdd((a) => ({ ...a, ...Object.fromEntries(shown.map((w) => [w.name, false])) }))} className="underline">None{filter ? " shown" : ""}</button>
                    </div>
                  </div>
                  <div className="max-h-44 overflow-y-auto border border-gray-800 rounded-lg divide-y divide-gray-800/70">
                    {shown.map((w) => (
                      <label key={w.name + w.lat} data-wpt={w.name} className="flex items-center gap-2.5 px-3 py-1.5 cursor-pointer hover:bg-gray-800/50">
                        <input type="checkbox" checked={!!isOn(w)} onChange={() => setAdd((a) => ({ ...a, [w.name]: !isOn(w) }))} className="accent-cyan-500" />
                        <span className="flex-1 truncate" title={w.name}>{w.name}</span><span className="text-xs text-gray-500">mile {w.pass.mile.toFixed(1)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div data-draft-stops>
                <p className="font-semibold text-white mb-1">{stops.length} stop{stops.length === 1 ? "" : "s"}</p>
                {stops.length > 0
                  ? <p className="text-xs text-gray-400 leading-relaxed">{stops.map((s, i) => <span key={i}>{i > 0 && " → "}<span className="text-gray-200">{s.station.name}</span> {s.mile.toFixed(1)}</span>)}</p>
                  : <p className="text-xs text-gray-500">No positions on this track yet. Add some above, or give your positions coordinates.</p>}
              </div>
            </>
          )}
          {error && <p className="text-xs text-red-400">{error}</p>}
        </div>
        <div className="px-6 py-4 border-t border-gray-800 flex flex-wrap items-center justify-end gap-3">
          <p className="text-xs text-gray-500 mr-auto">{hasStops ? "This replaces the stops in the editor. " : ""}You can change everything before you save the course.</p>
          <button onClick={onClose} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
          <button onClick={apply} disabled={busy || !stops.length} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm">{busy ? "Adding positions…" : adding.length ? `Add ${adding.length} position${adding.length === 1 ? "" : "s"} and fill in` : "Fill in the course"}</button>
        </div>
      </div>
    </div>
  );
}
