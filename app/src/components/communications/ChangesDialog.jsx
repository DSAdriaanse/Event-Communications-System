import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { db } from "@/api/ecs";
import { formatEventDateTime } from "@/lib/eventTime";

const WHAT = { event_logs: "Log entry", participant_status_updates: "Bib entry", resource_requests: "Resource request" };
const FIELD = { update_type: "type", aide_station_name: "station", from_callsign: "from", from_station: "from station", to_station: "to", message_type: "message type", station_name: "station", runner_name: "name", bib_number: "bib", acknowledged_by: "acknowledged by", requested_by: "requested by", fulfilled_by: "fulfilled by", recorded_by: "recorded by", check_status: "check", check_until: "until" };
const HIDE = /_id$|^event_id$|^stop_|^flag$/;
const shown = (o) => Object.entries(o || {}).filter(([k, v]) => !HIDE.test(k) && v !== "" && v !== null && v !== false && v !== 0);
const text = (v, tz) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT.*Z$/.test(v) ? formatEventDateTime(v, tz, false) : String(v === "" || v === null ? "(empty)" : v === true ? "yes" : v === false ? "no" : v));

/** For admins: entries that were edited or deleted afterwards, newest first. */
export default function ChangesDialog({ eventId, tz, onClose }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { db.changes.filter({ event_id: eventId }, "-at", 300).then(setRows).catch((e) => setError(e?.message || "Could not load the changes.")); }, [eventId]);
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div role="dialog" aria-label="Changes" className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-800">
          <div><h2 className="text-lg font-semibold text-white">Changes</h2><p className="text-xs text-gray-500 mt-1">Log entries, bib entries and resource requests that were edited or deleted afterwards. The callsign is what that device was set to, not proof of who it was.</p></div>
          <button onClick={onClose} aria-label="Close" className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="overflow-y-auto divide-y divide-gray-800">
          {error && <p className="px-6 py-4 text-sm text-red-400">{error}</p>}
          {rows?.length === 0 && <p className="px-6 py-10 text-center text-sm text-gray-500">Nothing was changed or deleted.</p>}
          {(rows || []).map((r) => (
            <div key={r.id} data-change={r.action} className="px-6 py-3 text-xs text-gray-400">
              <p className="text-sm text-white">{WHAT[r.collection] || r.collection} {r.action === "delete" ? <b className="text-red-400">deleted</b> : "edited"} <span className="text-xs text-gray-500">{formatEventDateTime(r.at, tz, false)} · {r.by || "no callsign"} · {r.login}</span></p>
              {r.action === "delete" ? shown(r.before).map(([k, v]) => <p key={k} className="break-words"><span className="text-gray-500">{FIELD[k] || k}:</span> {text(v, tz)}</p>)
                : Object.keys(r.after || {}).filter((k) => !HIDE.test(k)).map((k) => <p key={k} className="break-words"><span className="text-gray-500">{FIELD[k] || k}:</span> <s>{text(r.before?.[k] ?? "", tz)}</s> → <span className="text-gray-200">{text(r.after[k], tz)}</span></p>)}
            </div>
          ))}
          {rows?.length === 300 && <p className="px-6 py-3 text-xs text-gray-500">Only the latest 300 are shown.</p>}
        </div>
      </div>
    </div>
  );
}
