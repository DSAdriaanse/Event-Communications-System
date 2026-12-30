import { useState } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { discard, flush, useOutbox } from "@/lib/outbox";
import { typeLabel } from "@/lib/sightings";
import { formatEventTime } from "@/lib/eventTime";

const WHY = {
  offline: "No connection. They are sent when this phone is back in range, as long as this page is open.",
  signin: "Sign in again to send them.",
  event: "Some belong to another event. Sign in to that event to send them.",
};

/** Entries that are on this phone and not on the server yet. Shows nothing when there are none. */
export default function Outbox({ tz, className = "" }) {
  const { entries, problem } = useOutbox();
  const [open, setOpen] = useState(false);
  if (!entries.length) return null;
  const refused = entries.filter((e) => e.refused), waiting = entries.length - refused.length;
  const drop = (e) => { if (confirm(`Delete bib ${e.bib}, ${typeLabel(e.type)} at ${formatEventTime(e.at, tz, false)}? It was never sent.`)) discard(e.clientId); };
  return (
    <div data-outbox className={`rounded-xl border px-4 py-3 text-sm ${refused.length ? "bg-red-500/10 border-red-500/40 text-red-400" : "bg-amber-500/10 border-amber-500/40 text-amber-400"} ${className}`}>
      <div className="flex items-center gap-3">
        <CloudOff className="w-4 h-4 flex-shrink-0" />
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex-1 min-w-0 text-left font-semibold">
          {waiting > 0 && <span className="block">{waiting} {waiting === 1 ? "entry" : "entries"} waiting on this phone</span>}
          {refused.length > 0 && <span className="block">{refused.length} refused by the server</span>}
          <span className="block text-xs font-normal underline">{open ? "Hide" : "Show"} them</span>
        </button>
        {waiting > 0 && <button type="button" onClick={() => flush()} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-current text-xs font-semibold"><RefreshCw className="w-3.5 h-3.5" /> Send now</button>}
      </div>
      {waiting > 0 && WHY[problem] && <p className="text-xs mt-2">{WHY[problem]}</p>}
      {open && (
        <ul className="mt-2 space-y-1.5 max-h-60 overflow-y-auto">
          {entries.map((e) => (
            <li key={e.clientId} className="flex items-start gap-3 text-xs text-gray-300 bg-gray-900 rounded-lg px-3 py-2">
              <span className="flex-1 min-w-0"><b className="font-mono text-white">{e.bib}</b> {typeLabel(e.type)} {formatEventTime(e.at, tz, false)}{e.stationName ? ` · ${e.stationName}` : ""}{e.comment ? ` · ${e.comment}` : ""}{e.refused && <span className="block text-red-400">{e.refused}</span>}</span>
              <button type="button" onClick={() => drop(e)} className="text-gray-500 hover:text-red-400 underline">Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
