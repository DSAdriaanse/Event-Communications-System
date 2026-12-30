import { useEffect, useRef, useState } from "react";
import { db } from "@/api/ecs";
import { OVERLAY_COLORS, WAYPOINT_COLORS, WAYPOINT_SHAPES, overlayStats, overlayStyle, parseOverlayFile, syncWaypointPositions } from "@/lib/overlays";
import { Eye, EyeOff, Maximize2, Palette, Trash2, Upload } from "lucide-react";

// Side-panel section on the Event Map: upload GPX / KML / KMZ, show or hide (just for you), zoom, style, delete.
// Uploading a file with the same file name as an existing overlay replaces that overlay.

const SHAPE_PATH = {
  diamond: "M8 1.5 14.5 8 8 14.5 1.5 8Z", circle: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z",
  square: "M3 3h10v10H3Z", triangle: "M8 1.5 14.5 14 1.5 14Z",
};

/** A custom color picker that saves once you stop dragging, not on every pixel. */
function ColorPick({ value, onCommit, title }) {
  const [v, setV] = useState(value);
  const timer = useRef(null);
  useEffect(() => setV(value), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <input type="color" value={v} title={title}
      onChange={(e) => { setV(e.target.value); clearTimeout(timer.current); timer.current = setTimeout(() => onCommit(e.target.value), 450); }}
      className="w-6 h-6 p-0 bg-transparent border border-gray-600 rounded cursor-pointer" />
  );
}

function Swatches({ colors, value, onPick }) {
  return colors.map((c) => (
    <button key={c} onClick={() => onPick(c)} title={c}
      className={`w-5 h-5 rounded-full cursor-pointer border ${value.toLowerCase() === c ? "ring-2 ring-cyan-400 border-gray-900" : "border-gray-600"}`} style={{ background: c }} />
  ));
}

/** Track color, waypoint color and waypoint symbol for one overlay. Saved for everybody. */
function StyleEditor({ overlay, save }) {
  const st = overlayStyle(overlay);
  const auto = !overlay.waypoint_color;
  return (
    <div className="mt-2 pt-2 border-t border-gray-700 space-y-2" data-style-editor>
      <div>
        <p className="text-[11px] text-gray-500 mb-1">Track and area color</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Swatches colors={OVERLAY_COLORS} value={st.track} onPick={(c) => save({ color: c })} />
          <ColorPick value={st.track} title="Pick any color" onCommit={(c) => save({ color: c })} />
        </div>
      </div>
      <div>
        <p className="text-[11px] text-gray-500 mb-1">Waypoint color {auto && <span className="text-gray-600">(automatic: contrasts with the track)</span>}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Swatches colors={WAYPOINT_COLORS} value={auto ? "" : st.waypoint} onPick={(c) => save({ waypoint_color: c })} />
          <ColorPick value={st.waypoint} title="Pick any color" onCommit={(c) => save({ waypoint_color: c })} />
          <button onClick={() => save({ waypoint_color: "" })} disabled={auto} className="px-1.5 py-0.5 text-[11px] rounded border border-gray-600 text-gray-300 disabled:opacity-40 cursor-pointer">Auto</button>
        </div>
      </div>
      <div>
        <p className="text-[11px] text-gray-500 mb-1">Waypoint symbol</p>
        <div className="flex items-center gap-1.5">
          {WAYPOINT_SHAPES.map((sh) => (
            <button key={sh} onClick={() => save({ waypoint_shape: sh })} title={sh} data-shape={sh}
              className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer border ${st.shape === sh ? "border-cyan-400 bg-gray-700" : "border-gray-600"}`}>
              <svg width="16" height="16" viewBox="0 0 16 16"><path d={SHAPE_PATH[sh]} fill={st.waypoint} stroke={st.outline} strokeWidth="1.6" strokeLinejoin="round" /></svg>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function OverlayPanel({ eventId, overlays, hidden, toggleHidden, onFocus, onChanged }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [styling, setStyling] = useState(null);   // id of the overlay whose style editor is open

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

  const restyle = async (o, patch) => {
    try { await db.eventOverlays.update(o.id, patch); await onChanged?.(); }
    catch (e) { say(false, e?.response?.message || e?.message || "Could not save the style."); }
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
                <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: overlayStyle(o).track }} />
                <span className={`text-xs font-medium truncate flex-1 ${off ? "text-gray-500" : "text-white"}`} title={o.source_file}>{o.name}</span>
                <button onClick={() => setStyling(styling === o.id ? null : o.id)} title="Colors and symbols" className={`cursor-pointer ${styling === o.id ? "text-cyan-400" : "text-gray-500 hover:text-white"}`}><Palette className="w-3.5 h-3.5" /></button>
                <button onClick={() => toggleHidden(o.id)} title={off ? "Show on my map" : "Hide on my map"} className="text-gray-500 hover:text-white cursor-pointer">{off ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}</button>
                <button onClick={() => onFocus(o.id)} title="Zoom to overlay" className="text-gray-500 hover:text-white cursor-pointer"><Maximize2 className="w-3.5 h-3.5" /></button>
                <button onClick={() => remove(o)} title="Delete overlay" className="text-gray-500 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              {styling === o.id && <StyleEditor overlay={o} save={(patch) => restyle(o, patch)} />}
              <p className="text-[11px] text-gray-500 mt-1">{s.waypoints} waypoint{s.waypoints === 1 ? "" : "s"} · {s.lines} route/track{s.lines === 1 ? "" : "s"} · {s.areas} area{s.areas === 1 ? "" : "s"}</p>
            </div>
          );
        })}
        {msg && <p className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
      </div>
    </>
  );
}
