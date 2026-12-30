import { useEffect, useState } from "react";
import { db, callFunction } from "@/api/ecs";
import { DEFAULT_MAP, MAP_KEY, loadMapConfig, parseMapConfig } from "@/lib/mapConfig";
import { Map as MapIcon, Satellite, Save, Trash2 } from "lucide-react";

// Admin-only. Two integrations that used to need a file edit on the server:
//   aprs.fi API key  (app_config "aprs_api_key"; write-only here, the server only ever returns its last 4 characters)
//   map tile server  (app_config "map_tiles": url, key, darken, attribution)
// The server hooks and the map read these; the env file's APRS_FI_API_KEY still works as a fallback.

const APRS_KEY = "aprs_api_key";
const inputCls = "w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-cyan-500";
const btn = "px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50";
const errText = (e) => (e?.response?.message || e?.message || "Could not save.");

const TILE_EXAMPLES = [
  ["OpenStreetMap (no key, light; darkened below)", "https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
  ["CARTO dark (needs a key)", "https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?api_key={key}"],
  ["Stadia dark (needs a key)", "https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png?api_key={key}"],
  ["MapTiler dark (needs a key)", "https://api.maptiler.com/maps/dataviz-dark/{z}/{x}/{y}.png?key={key}"],
  ["Your own server (offline events)", "http://192.168.1.10:8080/tiles/{z}/{x}/{y}.png"],
];

export default function IntegrationSettings() {
  const [loading, setLoading] = useState(true);

  // aprs.fi
  const [aprsRec, setAprsRec] = useState(null);
  const [aprsNew, setAprsNew] = useState("");
  const [aprsMsg, setAprsMsg] = useState(null);
  const [aprsBusy, setAprsBusy] = useState(false);

  // map
  const [mapRec, setMapRec] = useState(null);
  const [map, setMap] = useState({ ...DEFAULT_MAP, url: "" });
  const [mapMsg, setMapMsg] = useState(null);
  const [mapBusy, setMapBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const rows = await db.appConfig.filter({ key: APRS_KEY });
        setAprsRec(rows[0] || null);
      } catch { /* shown as "not set" */ }
      const { cfg, record } = await loadMapConfig();
      setMapRec(record);
      setMap(record ? cfg : { ...DEFAULT_MAP, url: "" });
      setLoading(false);
    })();
  }, []);

  const upsert = async (rec, key, value) => (rec
    ? db.appConfig.update(rec.id, { value })
    : db.appConfig.create({ key, value }));

  // ---- aprs.fi
  const aprsIsSet = !!aprsRec?.value_hint;
  const saveAprs = async (value) => {
    setAprsBusy(true); setAprsMsg(null);
    try {
      const rec = await upsert(aprsRec, APRS_KEY, value.trim());
      setAprsRec(rec); setAprsNew("");
      setAprsMsg({ ok: true, text: value.trim() ? "aprs.fi key saved." : "aprs.fi key removed." });
    } catch (e) { setAprsMsg({ ok: false, text: errText(e) }); }
    setAprsBusy(false);
  };
  const pollNow = async () => {
    setAprsBusy(true); setAprsMsg(null);
    try {
      const { data } = await callFunction("aprsFiTracker", {});
      const text = data?.skipped ? data.reason
        : data?.updated !== undefined ? `Asked aprs.fi about ${data.queried} callsign(s); updated ${data.updated}.`
        : data?.message || "Done.";
      setAprsMsg({ ok: !data?.skipped, text });
    } catch (e) { setAprsMsg({ ok: false, text: errText(e) }); }
    setAprsBusy(false);
  };

  // ---- map
  const saveMap = async (cfg) => {
    setMapBusy(true); setMapMsg(null);
    try {
      const value = cfg ? JSON.stringify({ url: cfg.url.trim(), key: cfg.key.trim(), darken: !!cfg.darken, attribution: cfg.attribution || "" }) : "";
      const rec = await upsert(mapRec, MAP_KEY, value);
      setMapRec(rec);
      setMap(cfg ? parseMapConfig(value) : { ...DEFAULT_MAP, url: "" });
      setMapMsg({ ok: true, text: cfg ? "Map settings saved. Open the map to see them." : "Back to the default map (OpenStreetMap, darkened)." });
    } catch (e) { setMapMsg({ ok: false, text: errText(e) }); }
    setMapBusy(false);
  };
  const mapNeedsKey = map.url.includes("{key}") && !map.key.trim();

  if (loading) return null;

  return (
    <div className="space-y-6">
      {/* aprs.fi */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <Satellite className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-white">aprs.fi position tracking</h2>
        </div>
        <p className="text-xs text-gray-500 mb-3">
          The API key (free from your aprs.fi account) lets ECS poll positions for stations and operators set to APRS.fi, every 5 minutes.
          The key is stored on the server and is not shown again here.
        </p>
        <p className="text-xs mb-3">
          {aprsIsSet
            ? <span className="text-emerald-400">Key is set (ends in {aprsRec.value_hint}).</span>
            : <span className="text-amber-400">No key set in the app. {" "}<span className="text-gray-500">(A key in the server's env file, if any, is still used.)</span></span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <input type="password" autoComplete="off" value={aprsNew} onChange={(e) => setAprsNew(e.target.value)}
            placeholder={aprsIsSet ? "Enter a new key to replace it" : "aprs.fi API key"} className={`${inputCls} max-w-sm`} />
          <button onClick={() => saveAprs(aprsNew)} disabled={aprsBusy || !aprsNew.trim()}
            className={`${btn} bg-cyan-500 hover:bg-cyan-400 text-gray-950 flex items-center gap-2`}><Save className="w-4 h-4" />Save key</button>
          <button onClick={pollNow} disabled={aprsBusy} className={`${btn} bg-gray-800 hover:bg-gray-700 text-white`}>Poll now</button>
          {aprsIsSet && (
            <button onClick={() => { if (confirm("Remove the aprs.fi key?")) saveAprs(""); }} disabled={aprsBusy}
              className={`${btn} bg-gray-800 hover:bg-gray-700 text-red-400 flex items-center gap-2`}><Trash2 className="w-4 h-4" />Remove</button>
          )}
        </div>
        {aprsMsg && <p className={`text-xs mt-3 ${aprsMsg.ok ? "text-emerald-400" : "text-red-400"}`}>{aprsMsg.text}</p>}
      </div>

      {/* map tiles */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <MapIcon className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-white">Map tile server</h2>
        </div>
        <p className="text-xs text-gray-500 mb-3">
          Where the Event Map gets its background tiles. Leave the URL empty for the default (OpenStreetMap, no key). Use
          <code className="mx-1 text-cyan-300">{"{key}"}</code> in the URL where the provider wants the API key.
          Every logged-in browser loads the tiles itself, so this key is visible to your operators (use a provider's
          domain restriction if you can).
        </p>
        <div className="space-y-3 max-w-2xl">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Tile URL</label>
            <input value={map.url} onChange={(e) => setMap({ ...map, url: e.target.value })} placeholder={DEFAULT_MAP.url} className={`${inputCls} font-mono`} />
            <select value="" onChange={(e) => e.target.value && setMap({ ...map, url: e.target.value, darken: e.target.value.includes("openstreetmap") })}
              className={`${inputCls} mt-2 text-gray-400`}>
              <option value="">Fill in an example…</option>
              {TILE_EXAMPLES.map(([label, u]) => <option key={u} value={u}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">API key (replaces {"{key}"} in the URL)</label>
            <input value={map.key} onChange={(e) => setMap({ ...map, key: e.target.value })} autoComplete="off" placeholder="Optional" className={`${inputCls} font-mono`} />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Attribution shown on the map</label>
            <input value={map.attribution} onChange={(e) => setMap({ ...map, attribution: e.target.value })} placeholder="© OpenStreetMap contributors" className={inputCls} />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
            <input type="checkbox" checked={map.darken} onChange={(e) => setMap({ ...map, darken: e.target.checked })} />
            Darken the tiles (for light basemaps such as OpenStreetMap)
          </label>
        </div>
        {mapNeedsKey && <p className="text-xs text-amber-400 mt-3">The URL contains {"{key}"} but no key is entered.</p>}
        <div className="flex gap-2 mt-4">
          <button onClick={() => saveMap(map.url.trim() ? map : null)} disabled={mapBusy}
            className={`${btn} bg-cyan-500 hover:bg-cyan-400 text-gray-950 flex items-center gap-2`}><Save className="w-4 h-4" />Save</button>
          <button onClick={() => { if (confirm("Go back to the default map?")) saveMap(null); }} disabled={mapBusy || !mapRec?.value}
            className={`${btn} bg-gray-800 hover:bg-gray-700 text-white`}>Reset to default</button>
        </div>
        {mapMsg && <p className={`text-xs mt-3 ${mapMsg.ok ? "text-emerald-400" : "text-red-400"}`}>{mapMsg.text}</p>}
      </div>
    </div>
  );
}
