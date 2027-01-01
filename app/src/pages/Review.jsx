import { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import { acceptSighting, db, decideReview, loadReviews, reconcileRequest } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { formatEventDateTime } from "@/lib/eventTime";
import { FLAG_TEXT, typeLabel } from "@/lib/sightings";
import { steady } from "@/lib/steady";

const REASON = {
  deleted: "Deleted by net control, then the device's copy arrived",
  changed: "Corrected by net control, then the device's copy arrived",
  time: "The two times are more than 5 minutes apart",
  station: "Net control has it at another station, at the same time",
  unheard: "Net control has it, but it was not on the device's sheet. Heard wrong?",
};
const NCO = "NCO record", DEVICE = "Device record";          // the same words on the two versions and on the buttons
/** [[decision, label, what it does]], the first one is the most likely. */
function answersOf(r) {
  if (r.reason === "deleted") return [["mine", "Leave it deleted", ""], ["theirs", "Restore device record", ""]];
  if (r.reason !== "unheard") return [["mine", "Keep NCO record", ""], ["theirs", "Keep device record", "The NCO record is changed to what the device has"], ["both", "Keep both records", ""]];
  if (!r.theirs.bib) return [["mine", "Keep NCO record", ""], ["theirs", "Delete NCO record", ""]];
  // both are saved, so keeping one deletes the other. Reviews from before this was stored do not know which one the device's is.
  return [["theirs", "Keep device record", "Deletes the NCO record"], ...(r.theirs.record ? [["mine", "Keep NCO record", "Deletes the device record"]] : []), ["both", "Keep both records", ""]];
}
const card = "bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3";

/** What a station sent that does not agree with net control's record. Net control's version stays until somebody decides here. */
export default function Review() {
  const { activeEvent, activeEventId } = useEvent();
  return activeEvent ? <List key={activeEventId} event={activeEvent} /> : <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;
}

function List({ event }) {
  const tz = event.timezone || "America/Phoenix";
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    try { setData(await loadReviews(event.id)); setError(""); } catch (e) { setError(e.message); }
  }, [event.id]);
  useEffect(() => {
    load();
    const refresh = steady(load, 500);
    const offs = [db.reviews, db.participants, db.resourceRequests].map((c) => c.subscribe(refresh));
    return () => { refresh.stop(); offs.forEach((f) => f()); };
  }, [load]);

  const act = async (id, fn) => {
    if (busy) return;
    setBusy(id);
    let problem = "";
    try { const r = await fn(); if (r?.already) problem = `${r.already} decided this already.`; } catch (e) { problem = e.message; }
    await load();
    setError(problem); setBusy("");
  };

  const time = (v) => (v ? formatEventDateTime(v, tz, false) : "");
  const button = (id, label, fn, main) => <button key={label} type="button" disabled={!!busy} onClick={() => act(id, fn)} className={`edit-only px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 ${main ? "bg-cyan-500 hover:bg-cyan-400 text-gray-950" : "bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700"}`}>{label}</button>;

  /** One version. Values that differ from the other one are marked. */
  const version = (title, v, other, kind) => {
    const differs = (k) => other && !v.deleted && !other.deleted && (k === "at" ? time(v.at) !== time(other.at) : String(v[k] || "") !== String(other[k] || ""));
    const mark = (k, text) => (text ? <span className={differs(k) ? "text-amber-400" : ""}>{text}</span> : null);
    const main = kind === "bib" ? [mark("bib", v.bib && `Bib ${v.bib}`), mark("type", typeLabel(v.type))] : [mark("type", v.type && `${v.type}:`), mark("item", v.item)];
    return (
      <div className={`flex-1 min-w-[14rem] rounded-lg bg-gray-800/60 px-3 py-2 text-sm ${v.deleted ? "opacity-80" : ""}`}>
        <p className="text-xs text-gray-500">{title}</p>
        <p className={`font-semibold text-white break-words ${v.deleted ? "line-through" : ""}`}>{main[0]} {main[1]}</p>
        <p className="text-gray-300">{mark("at", time(v.at))}</p>
        <p className="text-xs text-gray-400 break-words">{[mark("station_name", v.station_name), v.priority && v.priority !== "Routine" ? <b className="text-red-400">{v.priority}</b> : null, v.status, v.by || v.requested_by, v.comment || v.notes].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}</p>
        {v.deleted && <p className="text-xs text-red-400 mt-1">Deleted{v.deleted_by ? ` by ${v.deleted_by}` : ""}{v.deleted_at ? `, ${time(v.deleted_at)}` : ""}</p>}
      </div>
    );
  };
  const nothing = <div className="flex-1 min-w-[14rem] rounded-lg border border-dashed border-gray-700 px-3 py-2 text-sm text-gray-500">Nothing like it on the device</div>;

  const conflict = (r) => {
    const near = r.reason === "unheard" && !r.theirs.bib ? null : r.theirs;
    return (
      <li key={r.id} data-review={r.reason} className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><p className="text-sm font-semibold text-amber-400">{REASON[r.reason]}</p>
          <p className="text-xs text-gray-500">{[r.station_name, r.sheet && `sheet ${r.sheet}`, r.form && `form ${r.form}`, `received ${time(r.at)}`].filter(Boolean).join(" · ")}</p></div>
        <div className="flex flex-wrap gap-3">{version(NCO, r.mine, near, r.kind)}{near ? version(r.reason === "unheard" ? `${DEVICE}, also saved` : DEVICE, near, r.mine, r.kind) : nothing}</div>
        <div className="flex flex-wrap gap-2">{answersOf(r).map(([answer, label, does], i) => <span key={answer} className="flex flex-col items-start">{button(r.id, label, () => decideReview(r.id, answer), i === 0)}{does && <span className="mt-1 text-xs text-gray-500">{does}</span>}</span>)}</div>
      </li>
    );
  };
  const removeOdd = async (r) => { if (confirm(`Delete this entry of bib ${r.bib}?`)) await db.participantStatusUpdates.delete(r.id); };
  const odd = (r) => (
    <li key={r.id} data-review="odd" className={card}>
      <p className="text-sm font-semibold text-amber-400">{FLAG_TEXT[r.flag] || "This entry does not fit."}</p>
      <div className="flex flex-wrap gap-3">{version(r.name && r.name !== "Unknown" ? r.name : "Entry", r, null, "bib")}</div>
      {r.flag === "off_course" && <p className="text-xs text-gray-500">If the entry is right, change the bib&apos;s race in Bib Entry.</p>}
      <div className="flex flex-wrap gap-2">{r.flag !== "off_course" && button(r.id, "Entry is right", () => acceptSighting(event.id, r.id), true)}{button(r.id, "Delete entry", () => removeOdd(r))}</div>
    </li>
  );
  const double = (r) => (
    <li key={r.id} data-review="double" className={card}>
      <p className="text-sm font-semibold text-amber-400">These may be the same request</p>
      <div className="flex flex-wrap gap-3">{r.mine ? version("First", r.mine, null, "request") : <div className="flex-1 min-w-[14rem] rounded-lg border border-dashed border-gray-700 px-3 py-2 text-sm text-gray-500">The first one was deleted</div>}{version("Second", r.theirs, null, "request")}</div>
      <div className="flex flex-wrap gap-2">{r.mine && button(r.id, "Same request", () => reconcileRequest(r.id, true), true)}{button(r.id, "Keep both", () => reconcileRequest(r.id, false), !r.mine)}</div>
    </li>
  );
  const section = (title, rows, show) => rows.length > 0 && <section data-section={title}><h2 className="text-sm font-semibold text-white mb-2">{title} ({rows.length})</h2><ul className="space-y-3">{rows.map(show)}</ul></section>;
  const left = data ? data.open.length + data.odd.length + data.doubles.length : 0;

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div><h1 className="text-2xl font-bold text-white">Data Review</h1><p className="text-gray-500 text-sm mt-1">Entries that do not agree. The NCO record stays until you decide, so this can wait for a quiet moment.</p></div>
        {error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>}
        {!data && !error && <p className="text-sm text-gray-500">Loading...</p>}
        {data && !left && <p data-empty className="flex items-center gap-2 text-sm text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3"><Check className="w-4 h-4" /> Nothing to review.</p>}
        {data && <>
          {section("Two versions", data.open, conflict)}
          {section("Requests that look the same", data.doubles, double)}
          {section("Bib entries that do not fit", data.odd, odd)}
          {data.done.length > 0 && (
            <details data-section="Decided" className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 text-sm text-gray-300">
              <summary className="cursor-pointer font-semibold text-white">Decided{data.done.length === 50 ? " (latest 50)" : ` (${data.done.length})`}</summary>
              <ul className="mt-2 divide-y divide-gray-800">{data.done.map((r) => <li key={r.id} className="py-2">
                <b className="text-white">{r.kind === "bib" ? `Bib ${(r.reason === "unheard" ? r.mine : r.theirs).bib}` : r.theirs.item}</b> {r.station_name}: {(answersOf(r).find(([a]) => a === r.decision) || [])[1]}
                <span className="block text-xs text-gray-500">{REASON[r.reason]} · {r.decided_by}, {time(r.decided_at)}</span></li>)}</ul>
            </details>)}
        </>}
      </div>
    </div>
  );
}
