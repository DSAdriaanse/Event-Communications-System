import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { GeoJSON, useMap } from "react-leaflet";
import L from "leaflet";
import { hiddenTrackSet, overlayStyle, trackColor, trackItems } from "@/lib/overlays";

// Draws the event's GPX/KML overlays on the Event Map (must be rendered inside <MapContainer>).
// Names and descriptions come from files anyone can upload, so they are only ever put in the page as TEXT
// (Leaflet popups and tooltips take HTML when given a string, so both are given DOM elements instead).

function popupFor(props) {
  const el = document.createElement("div");
  el.style.cssText = "min-width:140px;max-width:260px;font-size:12px;line-height:1.35";
  const title = document.createElement("div");
  title.style.cssText = "font-weight:700;margin-bottom:2px";
  title.textContent = props.name || (props.kind === "waypoint" ? "Waypoint" : props.kind === "area" ? "Area" : "Route");
  el.appendChild(title);
  if (props.desc) {
    const d = document.createElement("div");
    d.style.color = "#555";
    d.textContent = props.desc;
    el.appendChild(d);
  }
  return el;
}

const SIZE = 16;
// One SVG per waypoint symbol: filled with the waypoint color, outlined so it shows on any basemap
function waypointIcon(shape, fill, outline) {
  const half = SIZE / 2;
  const body = {
    diamond: `<polygon points="${half},1.5 ${SIZE - 1.5},${half} ${half},${SIZE - 1.5} 1.5,${half}"/>`,
    circle: `<circle cx="${half}" cy="${half}" r="${half - 2}"/>`,
    square: `<rect x="3" y="3" width="${SIZE - 6}" height="${SIZE - 6}"/>`,
    triangle: `<polygon points="${half},1.5 ${SIZE - 1.5},${SIZE - 2} 1.5,${SIZE - 2}"/>`,
  }[shape];
  return L.divIcon({
    className: "ecs-wpt",
    iconSize: [SIZE, SIZE], iconAnchor: [half, half],
    html: `<svg width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" fill="${fill}" stroke="${outline}" stroke-width="1.8" stroke-linejoin="round">${body}</svg>`,
  });
}

const MANY_WAYPOINTS = 1000;   // beyond this, plain canvas dots keep the map fast on phones

// Cheap fingerprint of the drawn geometry: the layer is rebuilt only when the FILE's content changes.
// (Recoloring or turning tracks on and off must not rebuild it: rebuilding a canvas layer on every style
// change sometimes failed to repaint, so colors saved correctly but the map kept showing the old ones.)
function fingerprint(geojson) {
  const s = JSON.stringify(geojson || null);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(h >>> 0).toString(36)}:${s.length}`;
}

function OverlayLayer({ overlay }) {
  const st = overlayStyle(overlay);
  const sig = useMemo(() => fingerprint(overlay.geojson), [overlay.geojson]);
  const keyOf = useMemo(() => new Map(trackItems(overlay.geojson).map((t) => [t.feature, t.key])), [overlay.geojson]);
  const many = useMemo(() => (overlay.geojson?.features || []).filter((f) => f.properties?.kind === "waypoint").length > MANY_WAYPOINTS, [overlay.geojson]);
  const ref = useRef(null);
  const ctx = useRef({});
  ctx.current = { overlay, st };
  // what the layers were built from: their feature objects and keys, and one entry per drawn feature
  const built = useRef({ sig: null, keyOf: null, list: [] });
  if (built.current.sig !== sig) built.current = { sig, keyOf, list: [] };

  const styleFn = useCallback((f) => {
    const { overlay: o, st: s } = ctx.current;
    const k = built.current.keyOf?.get(f);
    const c = k ? trackColor(o, k) : s.track;
    return { color: c, weight: 3, opacity: 0.85, fillColor: c, fillOpacity: 0.12 };
  }, []);
  const toPoint = useCallback((f, latlng) => {
    const s = ctx.current.st;
    return built.current.list.manyWaypoints
      ? L.circleMarker(latlng, { radius: 4, color: s.outline, weight: 1.5, fillColor: s.waypoint, fillOpacity: 1 })
      : L.marker(latlng, { icon: waypointIcon(s.shape, s.waypoint, s.outline), keyboard: false });
  }, []);
  built.current.list.manyWaypoints = many;
  const each = useCallback((f, layer) => {
    const p = f.properties || {};
    built.current.list.push({ layer, kind: p.kind, key: built.current.keyOf?.get(f) });
    layer.bindPopup(popupFor(p));
    if (p.kind === "waypoint" && p.name) {
      // Leaflet treats a string as HTML, so hand it an element holding plain text
      const tip = document.createElement("span");
      tip.textContent = p.name;
      layer.bindTooltip(tip, { direction: "top", offset: [0, -8] });
    }
  }, []);

  // Track colors and on/off: restyle the existing layers in place
  const tcJson = JSON.stringify(overlay.track_colors || {});
  const htJson = JSON.stringify(overlay.hidden_tracks || []);
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    const off = hiddenTrackSet(overlay);
    for (const it of built.current.list) {
      if (it.kind === "waypoint") continue;
      const hide = off.has(it.key);
      const on = g.hasLayer(it.layer);
      if (hide && on) g.removeLayer(it.layer);
      else if (!hide && !on) g.addLayer(it.layer);
      if (!hide) it.layer.setStyle(styleFn(it.layer.feature));
    }
  }, [tcJson, htJson, st.track, sig]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Waypoint color and symbol
  useLayoutEffect(() => {
    for (const it of built.current.list) {
      if (it.kind !== "waypoint") continue;
      if (it.layer.setIcon) it.layer.setIcon(waypointIcon(st.shape, st.waypoint, st.outline));
      else it.layer.setStyle({ color: st.outline, fillColor: st.waypoint });
    }
  }, [st.waypoint, st.shape, st.outline, sig]);   // eslint-disable-line react-hooks/exhaustive-deps

  return <GeoJSON ref={ref} key={`${overlay.id}:${sig}`} data={overlay.geojson} style={styleFn} pointToLayer={toPoint} onEachFeature={each} />;
}

/** Zooms to an overlay (focus = {id, n}) or to everything visible (id "all"); n changes on every request. */
function OverlayFocus({ overlays, focus }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    const list = focus.id === "all" ? overlays : overlays.filter((o) => o.id === focus.id);
    let bounds = null;
    for (const o of list) {
      try {
        const b = L.geoJSON(o.geojson).getBounds();
        if (b.isValid()) bounds = bounds ? bounds.extend(b) : b;
      } catch { /* a broken overlay must not break the map */ }
    }
    if (bounds) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
  }, [focus?.n]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function OverlayLayers({ overlays, hidden, focus }) {
  const shown = overlays.filter((o) => !hidden.has(o.id) && o.geojson?.features?.length);
  return (
    <>
      {shown.map((o) => <OverlayLayer key={o.id} overlay={o} />)}
      <OverlayFocus overlays={shown} focus={focus} />
    </>
  );
}
