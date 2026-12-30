import { useEffect } from "react";
import { GeoJSON, useMap } from "react-leaflet";
import L from "leaflet";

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

function OverlayLayer({ overlay }) {
  const color = overlay.color || "#f59e0b";
  return (
    <GeoJSON
      key={`${overlay.id}:${overlay.updated_date}:${color}`}
      data={overlay.geojson}
      style={() => ({ color, weight: 3, opacity: 0.85, fillColor: color, fillOpacity: 0.12 })}
      pointToLayer={(f, latlng) => L.circleMarker(latlng, { radius: 5, color: "#111827", weight: 1.5, fillColor: color, fillOpacity: 1 })}
      onEachFeature={(f, layer) => {
        const p = f.properties || {};
        layer.bindPopup(popupFor(p));
        if (p.kind === "waypoint" && p.name) {
          // Leaflet treats a string as HTML, so hand it an element holding plain text
          const tip = document.createElement("span");
          tip.textContent = p.name;
          layer.bindTooltip(tip, { direction: "top", offset: [0, -6] });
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
