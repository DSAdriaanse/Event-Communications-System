// Map tile settings. An admin sets them in the app (Events > Integrations); they are stored in app_config
// under the key "map_tiles" as JSON {url, key, darken, attribution}. With nothing set, the map uses the
// public OpenStreetMap tiles (no key needed), darkened to match the dark theme.
import { db } from "@/api/ecs";

export const MAP_KEY = "map_tiles";

export const DEFAULT_MAP = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  key: "",
  darken: true,
  attribution: "&copy; OpenStreetMap contributors",
};

export function parseMapConfig(value) {
  let cfg = {};
  try { cfg = value ? JSON.parse(value) : {}; } catch { cfg = {}; }
  const url = typeof cfg.url === "string" ? cfg.url.trim() : "";
  if (!url) return { ...DEFAULT_MAP };
  return {
    url,
    key: typeof cfg.key === "string" ? cfg.key.trim() : "",
    darken: !!cfg.darken,
    attribution: typeof cfg.attribution === "string" ? cfg.attribution : "",
  };
}

/** The tile URL the map should load: {key} is replaced by the API key. */
export function tileUrl(cfg) {
  return cfg.url.replace(/\{key\}/g, encodeURIComponent(cfg.key || ""));
}

/** Loads the saved settings (falls back to the defaults). Resolves to { cfg, record }. */
export async function loadMapConfig() {
  try {
    const rows = await db.appConfig.filter({ key: MAP_KEY });
    const record = rows[0] || null;
    return { cfg: parseMapConfig(record?.value), record };
  } catch {
    return { cfg: { ...DEFAULT_MAP }, record: null };
  }
}
