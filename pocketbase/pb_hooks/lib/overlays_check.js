// Validation for map overlays (event_overlays): GPX/KML files the browser converted to GeoJSON.
// Called from main.pb.js on create/update requests; throws a 400 the UI shows as a message.

const SHAPES = ["diamond", "circle", "square", "triangle"];
const GEOMETRIES = ["Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"];

/** Throws BadRequestError when a map overlay record is not drawable GeoJSON. */
function check(record) {
  ["color", "waypoint_color"].forEach((f) => {
    const c = record.getString(f);
    if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw new BadRequestError("Overlay colors must look like #22c55e.");
  });
  const shape = record.getString("waypoint_shape");
  if (shape && SHAPES.indexOf(shape) === -1) throw new BadRequestError("Waypoint symbol must be one of: " + SHAPES.join(", ") + ".");
  const tc = record.getString("track_colors");
  if (tc && tc !== "null") {
    let o;
    try { o = JSON.parse(tc); } catch (_) { throw new BadRequestError("Track colors are not valid JSON."); }
    if (!o || typeof o !== "object" || Array.isArray(o)) throw new BadRequestError("Track colors must be an object of track to color.");
    const keys = Object.keys(o);
    if (keys.length > 2000) throw new BadRequestError("Too many track colors (limit 2000).");
    keys.forEach((k) => {
      if (k.length > 250 || typeof o[k] !== "string" || !/^#[0-9a-fA-F]{6}$/.test(o[k])) {
        throw new BadRequestError("Track colors must look like #22c55e.");
      }
    });
  }
  const ht = record.getString("hidden_tracks");
  if (ht && ht !== "null") {
    let a;
    try { a = JSON.parse(ht); } catch (_) { throw new BadRequestError("Hidden tracks are not valid JSON."); }
    if (!Array.isArray(a) || a.length > 2000) throw new BadRequestError("Hidden tracks must be a list of at most 2000 track names.");
    a.forEach((k) => { if (typeof k !== "string" || k.length > 250) throw new BadRequestError("Hidden tracks must be a list of track names."); });
  }
  const raw = record.getString("geojson");
  if (!raw || raw === "null") return;
  let gj;
  try { gj = JSON.parse(raw); } catch (_) { throw new BadRequestError("Overlay data is not valid JSON."); }
  if (!gj || gj.type !== "FeatureCollection" || !Array.isArray(gj.features)) {
    throw new BadRequestError("Overlay data must be a GeoJSON FeatureCollection.");
  }
  if (gj.features.length > 20000) throw new BadRequestError("Overlay has too many features (limit 20000).");
  for (let i = 0; i < gj.features.length; i++) {
    const g = gj.features[i] && gj.features[i].geometry;
    if (!g || GEOMETRIES.indexOf(g.type) === -1 || !Array.isArray(g.coordinates)) {
      throw new BadRequestError("Overlay feature " + (i + 1) + " has a geometry the map cannot draw.");
    }
  }
}

module.exports = { check };
