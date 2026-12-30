import { useEffect } from "react";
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

function OverlayLayer({ overlay }) {
  const st = overlayStyle(overlay);
  const color = st.track;
  const tcJson = JSON.stringify(overlay.track_colors || {});
  const keyOf = new Map(trackItems(overlay.geojson).map((t) => [t.feature, t.key]));
  const off = hiddenTrackSet(overlay);
  const htJson = JSON.stringify(overlay.hidden_tracks || []);
  const colorOf = (f) => { const k = keyOf.get(f); return k ? trackColor(overlay, k) : color; };
  const many = (overlay.geojson?.features || []).filter((f) => f.properties?.kind === "waypoint").length > MANY_WAYPOINTS;
  return (
    <GeoJSON
      key={`${overlay.id}:${overlay.updated_date}:${color}:${st.waypoint}:${st.shape}:${tcJson}:${htJson}`}
      data={overlay.geojson}
      filter={(f) => !off.has(keyOf.get(f))}
      style={(f) => { const c = colorOf(f); return { color: c, weight: 3, opacity: 0.85, fillColor: c, fillOpacity: 0.12 }; }}
      pointToLayer={(f, latlng) => many
        ? L.circleMarker(latlng, { radius: 4, color: st.outline, weight: 1.5, fillColor: st.waypoint, fillOpacity: 1 })
        : L.marker(latlng, { icon: waypointIcon(st.shape, st.waypoint, st.outline), keyboard: false })}
      onEachFeature={(f, layer) => {
        const p = f.properties || {};
        layer.bindPopup(popupFor(p));
        if (p.kind === "waypoint" && p.name) {
          // Leaflet treats a string as HTML, so hand it an element holding plain text
          const tip = document.createElement("span");
          tip.textContent = p.name;
          layer.bindTooltip(tip, { direction: "top", offset: [0, -8] });
        }
      }}
    />
  );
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
