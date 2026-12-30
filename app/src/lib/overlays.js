// Map overlays: read a GPX / KML / KMZ file in the browser, reduce it to small GeoJSON, and work with the
// waypoints it contains. The result is stored in the event_overlays collection (one record per file).
//
//   parseOverlayFile(file)            -> { geojson, stats, suggestedName }   (throws Error with a readable message)
//   waypointsOf(overlays)             -> [{ name, lat, lng, overlayName }]    first overlay wins on duplicate names
//   findWaypoint(overlays, name)      -> one of the above or null
//   syncWaypointPositions(...)        -> moves positions linked to a waypoint when the file changes
import { gpx, kml } from "@tmcw/togeojson";
import { unzipSync, strFromU8 } from "fflate";
import { db } from "@/api/ecs";

export const OVERLAY_COLORS = ["#f59e0b", "#38bdf8", "#f472b6", "#a3e635", "#c084fc", "#fb7185", "#2dd4bf", "#facc15"];
export const WAYPOINT_COLORS = ["#ffffff", "#111827", "#facc15", "#ef4444", "#22c55e", "#38bdf8"];
export const WAYPOINT_SHAPES = ["diamond", "circle", "square", "triangle"];

// Perceived brightness 0..1 of "#rrggbb"
export function brightness(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** How an overlay is drawn. Waypoints default to a symbol that contrasts with the track color. */
export function overlayStyle(o) {
  const track = /^#[0-9a-f]{6}$/i.test(o?.color || "") ? o.color : OVERLAY_COLORS[0];
  const auto = brightness(track) > 0.6 ? "#111827" : "#ffffff";
  const wp = /^#[0-9a-f]{6}$/i.test(o?.waypoint_color || "") ? o.waypoint_color : auto;
  const shape = WAYPOINT_SHAPES.includes(o?.waypoint_shape) ? o.waypoint_shape : "diamond";
  return { track, waypoint: wp, shape, outline: brightness(wp) > 0.5 ? "#111827" : "#ffffff" };
}
/**
 * The tracks, routes and areas of an overlay that can be colored one by one.
 * key is the feature's name when that name is unique among them, otherwise "#<position in the file>",
 * so a color override survives replacing the file with a newer version that keeps the same names.
 */
export function trackItems(geojson) {
  const items = [];
  (geojson?.features || []).forEach((feature, i) => {
    const kind = feature.properties?.kind;
    if (kind === "line" || kind === "area") items.push({ feature, kind, index: i, name: (feature.properties?.name || "").trim() });
  });
  const count = {};
  items.forEach((t) => { count[t.name.toLowerCase()] = (count[t.name.toLowerCase()] || 0) + 1; });
  items.forEach((t) => { t.key = t.name && count[t.name.toLowerCase()] === 1 ? t.name : `#${t.index + 1}`; });
  return items;
}

/** Color a track is drawn in: its own override, otherwise the overlay's color. */
export function trackColor(overlay, key) {
  const c = overlay?.track_colors?.[key];
  return /^#[0-9a-f]{6}$/i.test(c || "") ? c : overlayStyle(overlay).track;
}

/** Keys of the tracks that are turned off for this overlay. */
export const hiddenTrackSet = (overlay) => new Set(Array.isArray(overlay?.hidden_tracks) ? overlay.hidden_tracks : []);

export const MAX_FILE_BYTES = 25 * 1024 * 1024;     // what we are willing to read
const MAX_GEOJSON_BYTES = 4 * 1024 * 1024;          // what we store (the server field allows 6 MB)
const MAX_WAYPOINTS = 5000;
// Tolerances in degrees (0.000005 is about 0.5 m, invisible on a map). The first drops only redundant GPS points;
// the rest are tried one by one only if the file is still too large to store.
const LINE_TOLERANCES = [0.000005, 0.00002, 0.00005, 0.0002, 0.0005];
const VISIBLE_TOLERANCE = 0.00002;

const round = (n, d) => { const m = 10 ** d; return Math.round(n * m) / m; };
const validPoint = (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])
  && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180;

/** Plain text from a description that may contain HTML (KML descriptions often do). Never kept as HTML. */
function plainText(s) {
  if (s && typeof s === "object") s = s.value;       // togeojson gives KML descriptions as {"@type":"html","value":"..."}
  if (typeof s !== "string" || !s) return "";
  const doc = new DOMParser().parseFromString(s, "text/html");
  doc.querySelectorAll("script,style").forEach((n) => n.remove());   // parsed, never run; just keep their code out of the text
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim().slice(0, 500);
}

// Douglas-Peucker (iterative, so very long tracks cannot overflow the stack)
function simplify(points, tol) {
  if (tol <= 0 || points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const sq = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      let d;
      if (len === 0) d = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
        d = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
      }
      if (d > max) { max = d; idx = i; }
    }
    if (max > sq && idx > -1) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Flatten GeometryCollections and keep only coordinates we can draw (lng, lat; no altitude or time). */
function* geometries(g) {
  if (!g) return;
  if (g.type === "GeometryCollection") { for (const x of g.geometries || []) yield* geometries(x); return; }
  yield g;
}

function buildCollection(source, tolerance) {
  const features = [];
  const stats = { waypoints: 0, lines: 0, areas: 0, points: 0 };
  for (const f of source.features || []) {
    const name = typeof f.properties?.name === "string" ? f.properties.name.trim().slice(0, 200) : "";
    const desc = plainText(f.properties?.desc ?? f.properties?.description);
    const props = { name, ...(desc ? { desc } : {}) };
    for (const g of geometries(f.geometry)) {
      const line = (cs) => simplify(cs.filter(validPoint).map(([x, y]) => [round(x, 6), round(y, 6)]), tolerance);
      const add = (geometry, kind) => features.push({ type: "Feature", properties: { ...props, kind }, geometry });
      if (g.type === "Point" && validPoint(g.coordinates)) {
        add({ type: "Point", coordinates: [round(g.coordinates[0], 6), round(g.coordinates[1], 6)] }, "waypoint");
        stats.waypoints++;
      } else if (g.type === "MultiPoint") {
        g.coordinates.filter(validPoint).forEach((c) => { add({ type: "Point", coordinates: [round(c[0], 6), round(c[1], 6)] }, "waypoint"); stats.waypoints++; });
      } else if (g.type === "LineString") {
        const cs = line(g.coordinates);
        if (cs.length >= 2) { add({ type: "LineString", coordinates: cs }, "line"); stats.lines++; stats.points += cs.length; }
      } else if (g.type === "MultiLineString") {
        const parts = g.coordinates.map(line).filter((cs) => cs.length >= 2);
        if (parts.length) { add({ type: "MultiLineString", coordinates: parts }, "line"); stats.lines++; stats.points += parts.reduce((n, p) => n + p.length, 0); }
      } else if (g.type === "Polygon" || g.type === "MultiPolygon") {
        const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
        const rings = polys.map((rs) => rs.map(line).filter((r) => r.length >= 4)).filter((rs) => rs.length);
        if (rings.length) {
          add(g.type === "Polygon" ? { type: "Polygon", coordinates: rings[0] } : { type: "MultiPolygon", coordinates: rings }, "area");
          stats.areas++;
        }
      }
    }
  }
  return { geojson: { type: "FeatureCollection", features }, stats };
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("That file is not valid XML.");
  return doc;
}

async function readText(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "kmz") {
    let entries;
    try { entries = unzipSync(new Uint8Array(await file.arrayBuffer())); } catch { throw new Error("That KMZ file could not be unzipped."); }
    const names = Object.keys(entries);
    const pick = names.find((n) => /(^|\/)doc\.kml$/i.test(n)) || names.find((n) => /\.kml$/i.test(n));
    if (!pick) throw new Error("No .kml file found inside that KMZ.");
    return { text: strFromU8(entries[pick]), kind: "kml" };
  }
  if (ext === "gpx" || ext === "kml") return { text: await file.text(), kind: ext };
  throw new Error("Choose a .gpx, .kml or .kmz file.");
}

export async function parseOverlayFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error(`That file is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / 1048576} MB.`);
  const { text, kind } = await readText(file);
  const doc = parseXml(text);
  const root = doc.documentElement.localName.toLowerCase();
  if (kind === "gpx" && root !== "gpx") throw new Error("That file does not look like a GPX file.");
  if (kind === "kml" && root !== "kml") throw new Error("That file does not look like a KML file.");
  const source = kind === "gpx" ? gpx(doc) : kml(doc);

  let result = null, used = 0;
  for (const tol of LINE_TOLERANCES) {
    result = buildCollection(source, tol);
    used = JSON.stringify(result.geojson).length;
    if (used <= MAX_GEOJSON_BYTES) { result.simplified = tol >= VISIBLE_TOLERANCE; break; }
  }
  if (used > MAX_GEOJSON_BYTES) throw new Error("That file is too detailed to store even after simplifying it. Split it or trim it down first.");
  if (result.stats.waypoints > MAX_WAYPOINTS) throw new Error(`Too many waypoints (${result.stats.waypoints}; the limit is ${MAX_WAYPOINTS}).`);
  const { waypoints, lines, areas } = result.stats;
  if (!waypoints && !lines && !areas) throw new Error("No waypoints, tracks, routes or areas found in that file.");

  const docName = doc.querySelector("metadata > name, Document > name, kml > Folder > name")?.textContent?.trim();
  return {
    geojson: result.geojson,
    stats: { ...result.stats, simplified: !!result.simplified, bytes: used },
    suggestedName: (docName || file.name.replace(/\.[^.]+$/, "")).slice(0, 200),
  };
}

// ------------------------------------------------------------------ waypoints

export function overlayStats(overlay) {
  const s = { waypoints: 0, lines: 0, areas: 0 };
  for (const f of overlay?.geojson?.features || []) {
    const k = f.properties?.kind;
    if (k === "waypoint") s.waypoints++; else if (k === "line") s.lines++; else if (k === "area") s.areas++;
  }
  return s;
}

const norm = (n) => String(n || "").trim().toLowerCase();

export function waypointsOf(overlays) {
  const seen = new Set();
  const out = [];
  for (const o of overlays || []) {
    for (const f of o.geojson?.features || []) {
      if (f.properties?.kind !== "waypoint" || f.geometry?.type !== "Point") continue;
      const name = f.properties.name;
      if (!name || seen.has(norm(name))) continue;
      seen.add(norm(name));
      out.push({ name, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], overlayName: o.name });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export const findWaypoint = (overlays, name) => waypointsOf(overlays).find((w) => norm(w.name) === norm(name)) || null;

/**
 * A file was uploaded, replaced or removed: move every position that takes its coordinates from a waypoint
 * to where that waypoint is now. A position whose waypoint no longer exists keeps its last coordinates.
 * Resolves to { moved, missing } (counts).
 */
export async function syncWaypointPositions(eventId, overlays) {
  const stations = await db.aideStations.filter({ event_id: eventId });
  let moved = 0, missing = 0;
  for (const st of stations) {
    if (st.position_source !== "Waypoint" || !st.waypoint_name) continue;
    const w = findWaypoint(overlays, st.waypoint_name);
    if (!w) { missing++; continue; }
    if (st.latitude === w.lat && st.longitude === w.lng) continue;
    await db.aideStations.update(st.id, { latitude: w.lat, longitude: w.lng });
    moved++;
  }
  return { moved, missing };
}
