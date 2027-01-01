import { setWho, who } from "@/lib/who";
import { useState } from "react";
import { X } from "lucide-react";
import { enterOther, newId } from "@/lib/sightings";
import { discard, enter } from "@/lib/outbox";
import { now } from "@/lib/clock";
import { DEFAULTS, PINNED } from "@/lib/watch";
import { fromEventLocalInput, getTzAbbr } from "@/lib/eventTime";

const STATUSES = [
  { id: "Checking", hint: "You are on it. Stays on the list." },
  { id: "Seems OK", hint: "Leaves the list for a while.", timed: true },
  { id: "Resting", hint: "Leaves the list until they should be moving.", timed: true },
  { id: "No contact", hint: "Tried, no answer. Stays on the list." },
  { id: "Needs help", hint: "Pinned to the top until you close it." },
  { id: "Search started", hint: "Pinned to the top until you close it." },
];
const LEFT = { id: "Has left", hint: "Logs the OUT that was missed." };
const NOTIFIED = { id: "Race notified", hint: "They know this bib is behind." };
const TIMES = [30, 60, 90, 120, 180, 240];
const input = "w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";

/** What net control found out about one bib. */
export default function CheckDialog({ row, eventId, tz, operators, onClose, onSaved }) {
  const { p, race, w } = row;
  const pinned = PINNED.includes(p.check_status);
  const usual = race?.check_min || DEFAULTS.check_min;
  const [status, setStatus] = useState("");
  const [minutes, setMinutes] = useState(usual);
  const [comment, setComment] = useState("");
  const [mile, setMile] = useState("");
  const [seenAt, setSeenAt] = useState("");
  const [callsign, setCallsign] = useState(() => who().callsign);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const list = [
    ...(pinned ? [{ id: "Resolved", hint: `Closes \u201c${p.check_status}\u201d.` }] : []),
    ...(w.behind ? [NOTIFIED] : []),
    ...(w.since && p.current_location_station_id ? [LEFT] : []),
    ...STATUSES,
    ...(!p.status || p.status === "Active" ? [w.seen ? { id: "Dropped", hint: "DNF. No longer watched." } : { id: "Did not start", hint: "DNS. No longer watched." }] : []),
  ];
  const timed = STATUSES.find((s) => s.id === status)?.timed;
  const ends = status === "Dropped" || status === "Did not start", left = status === LEFT.id;
  const leftAt = left && seenAt ? Date.parse(fromEventLocalInput(seenAt, tz)) : null;

  const save = async () => {
    setBusy(true); setError("");
    setWho({ callsign });
    if (left) {
      if (!leftAt || leftAt < w.since || leftAt > now().getTime()) { setError("That is before they came in, or in the future."); setBusy(false); return; }
      const clientId = newId();
      try {
        const r = await enter({ clientId, eventId, callsign: callsign.trim(), bib: p.bib_number, type: "Out", stationId: p.current_location_station_id, stationName: p.current_location_name, comment: comment.trim(), at: new Date(leftAt).toISOString() });
        if (r.refused) { discard(clientId); setError(r.refused); setBusy(false); } else onSaved(status);
      } catch { setError("This device cannot store it. Write it down."); setBusy(false); }
      return;
    }
    const r = await enterOther("check", eventId, {
        participantId: p.id, bib: p.bib_number, status, comment,
        until: timed ? new Date(now().getTime() + minutes * 60000).toISOString() : undefined,
        mile: ends ? undefined : mile, at: !ends && mile && seenAt ? fromEventLocalInput(seenAt, tz) : now().toISOString(),
    }, callsign.trim());
    if (r.refused) { setError(r.refused); setBusy(false); } else onSaved(status);
  };

  return (
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-label={`Check bib ${p.bib_number}`} className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-800">
          <h2 className="text-white font-semibold min-w-0 truncate"><span className="font-mono text-cyan-400">#{p.bib_number}</span> {p.runner_name}</h2>
          <button onClick={onClose} aria-label="Close" className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {list.map((s) => (
              <button key={s.id} onClick={() => setStatus(s.id)} aria-pressed={status === s.id}
                className={`text-left rounded-lg border px-3 py-2 ${status === s.id ? "border-cyan-500 bg-cyan-500/10" : "border-gray-700 bg-gray-800 hover:border-gray-500"}`}>
                <span className="block text-sm font-semibold text-white">{s.id}</span><span className="block text-xs text-gray-400">{s.hint}</span>
              </button>
            ))}
          </div>
          {timed && (
            <div>
              <p className="text-xs text-gray-400 mb-1.5">Back on the list, if not seen by then, in</p>
              <div className="flex flex-wrap gap-2">
                {[...new Set([usual, ...TIMES])].sort((a, b) => a - b).map((m) => (
                  <button key={m} onClick={() => setMinutes(m)} aria-pressed={minutes === m} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${minutes === m ? "bg-cyan-500 text-gray-950" : "bg-gray-800 text-gray-300"}`}>{m < 60 ? `${m} min` : `${m / 60 % 1 ? (m / 60).toFixed(1) : m / 60} h`}</button>
                ))}
              </div>
            </div>
          )}
          <div><label htmlFor="check-comment" className="text-xs text-gray-400 mb-1 block">Comment</label>
            <textarea id="check-comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Bib 58 saw them napping under a tree" className={`${input} resize-none`} /></div>
          {left && <div><label htmlFor="left-time" className="text-xs text-gray-400 mb-1 block">Left {p.current_location_name} at ({getTzAbbr(tz)}), as well as the station knows *</label>
            <input id="left-time" type="datetime-local" value={seenAt} onChange={(e) => setSeenAt(e.target.value)} className={input} /></div>}
          {!ends && !left && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label htmlFor="check-mile" className="text-xs text-gray-400 mb-1 block">Seen near mile <span className="text-gray-600">(optional)</span></label>
                <input id="check-mile" type="number" min="0" step="0.1" value={mile} onChange={(e) => setMile(e.target.value)} className={input} /></div>
              {mile && <div><label htmlFor="check-time" className="text-xs text-gray-400 mb-1 block">at ({getTzAbbr(tz)}), empty = now</label>
                <input id="check-time" type="datetime-local" value={seenAt} onChange={(e) => setSeenAt(e.target.value)} className={input} /></div>}
              {mile && <p className="sm:col-span-2 text-xs text-gray-500">Their expected arrival is worked out again from there.</p>}
            </div>
          )}
          <div><label htmlFor="check-call" className="text-xs text-gray-400 mb-1 block">Your callsign</label>
            <input id="check-call" list="check-operators" value={callsign} onChange={(e) => setCallsign(e.target.value.toUpperCase())} className={`${input} font-mono`} />
            <datalist id="check-operators">{operators.map((o) => <option key={o.id} value={o.callsign} />)}</datalist></div>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        </div>
        <div className="flex justify-end gap-3 px-5 py-4 border-t border-gray-800">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
          <button onClick={save} disabled={!status || busy || (left && !leftAt)} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm">{left ? "Log the OUT" : "Save check"}</button>
        </div>
      </div>
    </div>
  );
}
