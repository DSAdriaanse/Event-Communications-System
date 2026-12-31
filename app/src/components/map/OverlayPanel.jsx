import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { db } from "@/api/ecs";
import { OVERLAY_COLORS, WAYPOINT_COLORS, WAYPOINT_SHAPES, hiddenTrackSet, overlayStats, overlayStyle, parseOverlayFile, syncWaypointPositions, trackColor, trackItems } from "@/lib/overlays";
import { Eye, EyeOff, Maximize2, Palette, Trash2, Upload } from "lucide-react";

// Side-panel section on the Map: upload GPX / KML / KMZ, show or hide (just for you), zoom, style, delete.
// Uploading a file with the same file name as an existing overlay replaces that overlay.

const SHAPE_PATH = {
  diamond: "M8 1.5 14.5 8 8 14.5 1.5 8Z", circle: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z",
  square: "M3 3h10v10H3Z", triangle: "M8 1.5 14.5 14 1.5 14Z",
};

export const BASIC_COLORS = [
  "#ef4444", "#f97316", "#f59e0b", "#facc15", "#22c55e", "#14b8a6", "#38bdf8",
  "#2563eb", "#8b5cf6", "#ec4899", "#a16207", "#ffffff", "#9ca3af", "#111827",
];

/** "#ABC", "abc", "ff8800", " #FF8800 " -> "#ff8800"; anything else -> null */
export function normalizeHex(text) {
  let t = String(text || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(t)) t = t.split("").map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/i.test(t) ? "#" + t.toLowerCase() : null;
}

/**
 * Color button + popover: basic colors, a hex box (type or paste), and the browser's full picker.
 * Nothing is saved until a color is chosen: a swatch click, Enter or a pasted valid code in the hex box,
 * or closing the browser's picker. Escape or clicking away closes it without a change.
 */
function ColorPick({ value, onCommit, title }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [text, setText] = useState(value);
  const btn = useRef(null);
  const pop = useRef(null);
  const native = useRef(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;

  const choose = (hex) => { setOpen(false); if (hex && hex.toLowerCase() !== String(value).toLowerCase()) commit.current(hex); };

  const toggle = () => {
    if (open) { setOpen(false); return; }
    const r = btn.current.getBoundingClientRect();
    const W = 228, H = 236;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)),
      top: r.bottom + H + 8 > window.innerHeight ? Math.max(8, r.top - H - 4) : r.bottom + 4,
    });
    setText(value);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!pop.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === "Escape") setOpen(false); };
    const opened = Date.now();
    const close = (e) => { if (Date.now() - opened > 250 && !pop.current?.contains(e.target)) setOpen(false); };   // scrolling the list moves the button away
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);

  // the browser's own picker: it fires "change" when it is closed
  useEffect(() => {
    const node = native.current;
    if (!open || !node) return;
    const done = () => choose(node.value);
    node.addEventListener("change", done);
    return () => node.removeEventListener("change", done);
  }, [open, value]);   // eslint-disable-line react-hooks/exhaustive-deps

  const valid = normalizeHex(text);
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} title={title || "Choose a color"} data-color-btn
        className="w-6 h-6 rounded border border-gray-500 cursor-pointer flex-shrink-0" style={{ background: value }} />
      {open && pos && createPortal(
        <div ref={pop} data-color-pop style={{ position: "fixed", left: pos.left, top: pos.top, width: 228, zIndex: 10000 }}
          className="rounded-lg border border-gray-600 bg-gray-900 p-2.5 shadow-xl">
          <div className="grid grid-cols-7 gap-1.5 mb-2.5">
            {BASIC_COLORS.map((c) => (
              <button key={c} type="button" onClick={() => choose(c)} title={c} data-color-swatch={c}
                className={`w-6 h-6 rounded-full cursor-pointer border ${String(value).toLowerCase() === c ? "ring-2 ring-cyan-400 border-gray-900" : "border-gray-500"}`} style={{ background: c }} />
            ))}
          </div>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-6 h-6 rounded border border-gray-500 flex-shrink-0" style={{ background: valid || "transparent" }} />
            <input data-color-hex value={text} maxLength={9} spellCheck={false} autoFocus placeholder="#rrggbb"
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => { const hex = normalizeHex(e.clipboardData.getData("text")); if (hex) { e.preventDefault(); setText(hex); choose(hex); } }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (valid) choose(valid); } }}
              className={`min-w-0 flex-1 px-2 py-1 rounded bg-gray-800 text-xs font-mono text-gray-100 border ${text && !valid ? "border-red-500" : "border-gray-600"} outline-none focus:border-cyan-500`} />
            <button type="button" onClick={() => valid && choose(valid)} disabled={!valid} data-color-apply
              className="px-2 py-1 text-xs rounded bg-cyan-700 text-white disabled:opacity-40 cursor-pointer">Use</button>
          </div>
          <label className="flex items-center justify-between text-[11px] text-gray-400">
            <span>More colors</span>
            <input ref={native} type="color" defaultValue={valid || value} data-color-native className="w-10 h-6 p-0 bg-transparent border border-gray-600 rounded cursor-pointer" />
          </label>
        </div>, document.body)}
    </>
  );
}

function Swatches({ colors, value, onPick }) {
  return colors.map((c) => (
    <button key={c} onClick={() => onPick(c)} title={c}
      className={`w-5 h-5 rounded-full cursor-pointer border ${value.toLowerCase() === c ? "ring-2 ring-cyan-400 border-gray-900" : "border-gray-600"}`} style={{ background: c }} />
  ));
}

const MAX_TRACK_ROWS = 200;

/** One row per track, route or area in the file: its color (the overlay's color unless changed) and a Reset. */
function TrackColors({ overlay, save }) {
  const items = trackItems(overlay.geojson);
  if (!items.length) return null;
  const set = overlay.track_colors || {};
  // patches are functions of the freshest saved overlay, so two quick edits never overwrite each other
  const put = (key, color) => save((o) => {
    const next = { ...(o.track_colors || {}) };
    if (color) next[key] = color; else delete next[key];
    return { track_colors: next };
  });
  const off = hiddenTrackSet(overlay);
  const setHidden = (key, hide) => save((o) => {
    const cur = hiddenTrackSet(o);
    if (hide) cur.add(key); else cur.delete(key);
    return { hidden_tracks: [...cur] };
  });
  const changed = items.filter((t) => set[t.key]).length;
  const hiddenCount = items.filter((t) => off.has(t.key)).length;
  return (
    <div data-track-colors>
      <div className="flex items-center justify-between mb-1">
        <p className="text-[11px] text-gray-500">Individual tracks ({items.length}{hiddenCount ? `, ${hiddenCount} off` : ""}). Unchanged ones use the color above. The eye turns a track on or off for everyone.</p>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mb-1.5 text-[11px]">
        <button onClick={() => save({ hidden_tracks: items.map((t) => t.key) })} disabled={hiddenCount === items.length} className="text-gray-300 underline disabled:opacity-40 disabled:no-underline cursor-pointer">Turn all off</button>
        <button onClick={() => save({ hidden_tracks: [] })} disabled={!hiddenCount} className="text-gray-300 underline disabled:opacity-40 disabled:no-underline cursor-pointer">Turn all on</button>
        <button onClick={() => save({ track_colors: {} })} disabled={!changed} className="text-gray-300 underline disabled:opacity-40 disabled:no-underline cursor-pointer">Reset all colors</button>
      </div>
      <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
        {items.slice(0, MAX_TRACK_ROWS).map((t) => (
          <div key={t.key} data-track={t.key} data-off={off.has(t.key) ? "1" : "0"} className={`flex items-center gap-2 ${off.has(t.key) ? "opacity-50" : ""}`}>
            <button onClick={() => setHidden(t.key, !off.has(t.key))} title={off.has(t.key) ? "Turn this track on" : "Turn this track off"} data-toggle className="text-gray-400 hover:text-white cursor-pointer flex-shrink-0">
              {off.has(t.key) ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            <ColorPick value={trackColor(overlay, t.key)} title="Color for this track" onCommit={(c) => put(t.key, c)} />
            <span className="text-xs text-gray-200 leading-tight break-words min-w-0 flex-1" title={t.name || "Unnamed"}>{t.name || <em className="text-gray-500">Unnamed {t.kind === "area" ? "area" : "track"}</em>}</span>
            <button onClick={() => put(t.key, null)} disabled={!set[t.key]} className="px-1.5 py-0.5 text-[11px] rounded border border-gray-600 text-gray-300 disabled:opacity-30 cursor-pointer">Reset</button>
          </div>
        ))}
      </div>
      {items.length > MAX_TRACK_ROWS && <p className="text-[11px] text-gray-500 mt-1">Showing the first {MAX_TRACK_ROWS} of {items.length}.</p>}
    </div>
  );
}

/** Track color, waypoint color and waypoint symbol for one overlay. Saved for everybody. */
function StyleEditor({ overlay, save }) {
  const st = overlayStyle(overlay);
  const auto = !overlay.waypoint_color;
  return (
    <div className="mt-2 pt-2 border-t border-gray-700 space-y-2" data-style-editor>
      <div>
        <p className="text-[11px] text-gray-500 mb-1">Overlay color (all tracks and areas)</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Swatches colors={OVERLAY_COLORS} value={st.track} onPick={(c) => save({ color: c })} />
          <ColorPick value={st.track} title="Pick any color" onCommit={(c) => save({ color: c })} />
        </div>
      </div>
      <TrackColors overlay={overlay} save={save} />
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

  // Style saves run one at a time, each built from the latest saved copy of the overlay.
  const latest = useRef(overlays);
  latest.current = overlays;
  const queue = useRef(Promise.resolve());
  const restyle = (id, patch) => {
    queue.current = queue.current.then(async () => {
      try {
        const o = latest.current.find((x) => x.id === id);
        if (!o) return;
        await db.eventOverlays.update(id, typeof patch === "function" ? patch(o) : patch);
        await onChanged?.();
        await new Promise((r) => setTimeout(r, 0));   // let the refreshed list render before the next save reads it
      } catch (e) { say(false, e?.response?.message || e?.message || "Could not save the style."); }
    });
    return queue.current;
  };

  return (
    <>
      <div className="px-4 py-3 border-t border-b border-gray-800 mt-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Overlays</h2>
        <button onClick={() => input.current?.click()} disabled={busy || !eventId}
          title={eventId ? "Upload a GPX, KML or KMZ file" : "Select an event first"}
          className="edit-only flex items-center gap-1.5 px-2 py-1 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded text-[11px] text-gray-300 disabled:opacity-40">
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
                <button onClick={() => setStyling(styling === o.id ? null : o.id)} title="Colors and symbols" className={`edit-only cursor-pointer ${styling === o.id ? "text-cyan-400" : "text-gray-500 hover:text-white"}`}><Palette className="w-3.5 h-3.5" /></button>
                <button onClick={() => toggleHidden(o.id)} title={off ? "Show on my map" : "Hide on my map"} className="text-gray-500 hover:text-white cursor-pointer">{off ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}</button>
                <button onClick={() => onFocus(o.id)} title="Zoom to overlay" className="text-gray-500 hover:text-white cursor-pointer"><Maximize2 className="w-3.5 h-3.5" /></button>
                <button onClick={() => remove(o)} title="Delete overlay" className="edit-only text-gray-500 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              {styling === o.id && <div className="edit-only"><StyleEditor overlay={o} save={(patch) => restyle(o.id, patch)} /></div>}
              <p className="text-[11px] text-gray-500 mt-1">{s.waypoints} waypoint{s.waypoints === 1 ? "" : "s"} · {s.lines} route/track{s.lines === 1 ? "" : "s"} · {s.areas} area{s.areas === 1 ? "" : "s"}</p>
            </div>
          );
        })}
        {msg && <p className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
      </div>
    </>
  );
}
