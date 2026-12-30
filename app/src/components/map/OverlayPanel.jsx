import { useRef, useState } from "react";
import { db } from "@/api/ecs";
import { OVERLAY_COLORS, overlayStats, parseOverlayFile, syncWaypointPositions } from "@/lib/overlays";
import { Eye, EyeOff, Maximize2, Trash2, Upload } from "lucide-react";

// Side-panel section on the Event Map: upload GPX / KML / KMZ, show or hide (just for you), zoom, recolor, delete.
// Uploading a file with the same file name as an existing overlay replaces that overlay.

export default function OverlayPanel({ eventId, overlays, hidden, toggleHidden, onFocus, onChanged }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const say = (ok, text) => setMsg({ ok, text });

  const upload = async (file) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const parsed = await parseOverlayFile(file);
      const existing = overlays.find((o) => o.source_file === file.name);
      if (existing && !confirm(`Replace "${existing.name}" with the new ${file.name}?\nPositions linked to its waypoints will move to the new locations.`)) { setBusy(false); return; }

      let saved;
      if (existing) saved = await db.eventOverlays.update(existing.id, { geojson: parsed.geojson });
      else saved = await db.eventOverlays.create({
        event_id: eventId, name: parsed.suggestedName, source_file: file.name,
        color: OVERLAY_COLORS[overlays.length % OVERLAY_COLORS.length], geojson: parsed.geojson,
      });
      const next = [...overlays.filter((o) => o.id !== saved.id), { ...saved, geojson: parsed.geojson }];
      const sync = await syncWaypointPositions(eventId, next);
      const { waypoints, lines, areas } = parsed.stats;
      const parts = [waypoints && `${waypoints} waypoint${waypoints > 1 ? "s" : ""}`, lines && `${lines} route${lines > 1 ? "s" : ""}/track${lines > 1 ? "s" : ""}`, areas && `${areas} area${areas > 1 ? "s" : ""}`].filter(Boolean);
      say(true, `${existing ? "Replaced" : "Added"} "${saved.name}": ${parts.join(", ")}.`
        + (parsed.stats.simplified ? " Long tracks were simplified." : "")
        + (sync.moved ? ` ${sync.moved} position${sync.moved > 1 ? "s" : ""} moved to their waypoint.` : "")
        + (sync.missing ? ` ${sync.missing} linked position${sync.missing > 1 ? "s have" : " has"} a waypoint that is not in the file (kept the old location).` : ""));
      await onChanged?.();
      onFocus(saved.id);
    } catch (e) { say(false, e?.response?.message || e?.message || "Upload failed."); }
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  const remove = async (o) => {
    if (!confirm(`Delete overlay "${o.name}"?\nPositions linked to its waypoints keep their last location.`)) return;
    setBusy(true);
    try { await db.eventOverlays.delete(o.id); await onChanged?.(); say(true, `Deleted "${o.name}".`); }
    catch (e) { say(false, e?.message || "Delete failed."); }
    setBusy(false);
  };

  const recolor = async (o) => {
    const i = OVERLAY_COLORS.indexOf(o.color);
    try { await db.eventOverlays.update(o.id, { color: OVERLAY_COLORS[(i + 1) % OVERLAY_COLORS.length] }); await onChanged?.(); } catch { /* shown next refresh */ }
  };

  return (
    <>
      <div className="px-4 py-3 border-t border-b border-gray-800 mt-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Overlays</h2>
        <button onClick={() => input.current?.click()} disabled={busy || !eventId}
          title={eventId ? "Upload a GPX, KML or KMZ file" : "Select an event first"}
          className="flex items-center gap-1.5 px-2 py-1 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded text-[11px] text-gray-300 disabled:opacity-40">
          <Upload className="w-3 h-3" /> {busy ? "Working…" : "Upload"}
        </button>
        <input ref={input} type="file" accept=".gpx,.kml,.kmz" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      <div className="p-3 space-y-2">
        {overlays.length === 0 && <p className="text-xs text-gray-600">No overlays yet. Upload a course or route file (GPX, KML, KMZ) to draw it on the map. Its waypoints can be used as position locations.</p>}
        {overlays.map((o) => {
          const s = overlayStats(o);
          const off = hidden.has(o.id);
          return (
            <div key={o.id} className="bg-gray-800 rounded-lg px-3 py-2" data-overlay={o.name}>
              <div className="flex items-center gap-2">
                <button onClick={() => recolor(o)} title="Change color" className="w-3 h-3 rounded-full flex-shrink-0 cursor-pointer" style={{ background: o.color || "#f59e0b" }} />
                <span className={`text-xs font-medium truncate flex-1 ${off ? "text-gray-500" : "text-white"}`} title={o.source_file}>{o.name}</span>
                <button onClick={() => toggleHidden(o.id)} title={off ? "Show on my map" : "Hide on my map"} className="text-gray-500 hover:text-white cursor-pointer">{off ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}</button>
                <button onClick={() => onFocus(o.id)} title="Zoom to overlay" className="text-gray-500 hover:text-white cursor-pointer"><Maximize2 className="w-3.5 h-3.5" /></button>
                <button onClick={() => remove(o)} title="Delete overlay" className="text-gray-500 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              <p className="text-[11px] text-gray-500 mt-1">{s.waypoints} waypoint{s.waypoints === 1 ? "" : "s"} · {s.lines} route/track{s.lines === 1 ? "" : "s"} · {s.areas} area{s.areas === 1 ? "" : "s"}</p>
            </div>
          );
        })}
        {msg && <p className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
      </div>
    </>
  );
}
