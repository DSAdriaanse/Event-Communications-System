import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { markRelayed, putOnSheet, useOutbox } from "@/lib/outbox";
import { isEmergency, priorityOf, relayList, sheetCode } from "@/lib/relay";
import { typeLabel } from "@/lib/sightings";
import { knownStations, stationIn, who } from "@/lib/who";
import { formatEventTime, getTzAbbr } from "@/lib/eventTime";

/**
 * Everything that did not reach the server, in large letters, to read out over the radio. Same order as the paper form and Station Data Entry.
 * The whole sheet has one code. Net control reads back a confirmation code; with that the sheet is done, and the next one starts empty.
 */
export default function RelaySheet({ tz, eventId, stations = [], onClose }) {
  const outbox = useOutbox(), entries = outbox.entries.filter((e) => !e.refused && (!eventId || e.eventId === eventId));
  const [copied, setCopied] = useState(() => new Set());     // lines the radio operator has read
  const [form, setForm] = useState("");
  const [old, setOld] = useState(false);
  const list = relayList(entries.filter((e) => !e.relayed && !e.handed)), all = [...list.requests, ...list.bibs, ...list.messages], done = entries.filter((e) => e.relayed);
  const where = (e) => e.stationName || e.data?.station_name || e.data?.from_station || "", names = [...new Set(all.map(where).filter(Boolean))];
  const code = all.find((e) => e.sheet)?.sheet || "", loose = all.filter((e) => e.sheet !== code || !code).map((e) => e.clientId).join();
  useEffect(() => {
    if (!loose) return;
    const id = all.find((e) => e.stationId)?.stationId;
    const st = stations.find((s) => s.id === id || (!id && s.name === names[0])) || (names[0] ? { id, name: names[0] } : stationIn(stations.length ? stations : knownStations(all[0].eventId), who()));
    putOnSheet(loose.split(","), code || sheetCode(all[0].eventId, st), names.length > 1 ? null : st);
  }, [loose, code]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const was = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = was; }; }, []);
  const toggle = (id) => setCopied((c) => { const n = new Set(c); if (!n.delete(id)) n.add(id); return n; });
  const left = all.filter((e) => !copied.has(e.clientId)).length;
  const time = (e) => formatEventTime(e.at, tz, false), place = (e) => (names.length > 1 ? where(e) : "");
  const line = (e, main, small) => {
    const on = copied.has(e.clientId);
    return (
      <button key={e.clientId} type="button" data-relay={e.clientId} aria-pressed={on} onClick={() => toggle(e.clientId)}
        className={`w-full flex items-start gap-3 text-left px-3 py-3 border-b border-gray-300 ${on ? "text-gray-400 line-through" : isEmergency(e) ? "text-red-700" : "text-black"}`}>
        <span className={`mt-1 w-6 h-6 flex-shrink-0 rounded border-2 flex items-center justify-center ${on ? "bg-emerald-600 border-emerald-600 text-white" : "border-gray-500"}`}>{on && <Check className="w-4 h-4" />}</span>
        <span className="flex-1 min-w-0 text-xl font-semibold leading-snug break-words">{main}{small && <span className="block text-base font-normal">{small}</span>}</span>
        <span className="font-mono text-xl font-bold">{time(e)}</span>
      </button>
    );
  };
  const confirmed = () => { markRelayed(all.map((e) => e.clientId), form.trim()); onClose(); };
  const part = (title, rows, show) => rows.length > 0 && <section data-part={title}><h3 className="bg-gray-200 text-black text-sm font-bold px-3 py-1.5">{title} ({rows.length})</h3>{rows.map(show)}</section>;
  return (
    <div role="dialog" aria-label="For the radio operator" className="fixed inset-x-0 bottom-0 top-[var(--bar)] z-[10000] bg-white text-black flex flex-col">
      <div style={{ paddingTop: "calc(0.75rem + var(--safe))" }} className="flex-none flex items-start justify-between gap-3 px-3 py-3 border-b-2 border-black">
        <div className="flex-1 min-w-0"><h2 className="text-lg font-bold leading-tight">{names.length === 1 ? names[0] : "For the radio operator"}</h2><p className="text-sm">Read the sheet code first, then the list. Tap a line when it is read. 24-hour times, {getTzAbbr(tz)}.</p></div>
        {code && <p data-sheet-code className="text-right text-xs">Sheet<b className="block font-mono text-2xl leading-tight whitespace-nowrap">{code}</b></p>}
        <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-1"><X className="w-6 h-6" /></button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {part("Requests", list.requests, (e) => line(e, <>{e.data.type}: {e.data.quantity ? `${e.data.quantity} ${e.data.unit || ""} ` : ""}{e.data.item}</>, [priorityOf(e) !== "Routine" && priorityOf(e).toUpperCase(), e.data.notes, place(e)].filter(Boolean).join(" · ")))}
        {part("Bibs", list.bibs, (e) => line(e, <><span className="font-mono">{e.bib}</span> {typeLabel(e.type)}</>, [e.comment, place(e)].filter(Boolean).join(" · ")))}
        {part("Messages", list.messages, (e) => line(e, e.data.content, [priorityOf(e) !== "Routine" && priorityOf(e), `${e.data.from_callsign || e.data.from_station} to ${e.data.to_station}`].filter(Boolean).join(" · ")))}
        {!all.length && <p className="px-4 py-12 text-center text-lg">{done.length ? "Net control has everything by radio." : "Everything has been sent. Net control has it all, no need to read it out."}</p>}
        {done.length > 0 && <div className="py-4 text-center"><button type="button" onClick={() => setOld(!old)} className="text-sm underline">{old ? "Hide" : "Show"} {done.length} read out before</button>
          {old && <ul className="mt-2 px-3 text-left text-sm text-gray-600">{done.map((e) => <li key={e.clientId}>{time(e)} {e.kind === "request" ? `${e.data.type}: ${e.data.item}` : e.kind ? e.data.content : `${e.bib} ${typeLabel(e.type)}`}{e.form ? `, confirmation ${e.form}` : ""}</li>)}</ul>}</div>}
      </div>
      <div className="flex-none px-3 py-3 border-t-2 border-black">
        {all.length > 0 ? <>
          <p className="text-sm mb-2">{left ? `${left} of ${all.length} to read. ` : ""}Then net control reads back a confirmation code:</p>
          <div className="flex gap-3"><input aria-label="Confirmation code" placeholder="Code" value={form} maxLength={6} inputMode="numeric" autoComplete="off" onChange={(e) => setForm(e.target.value.replace(/\D/g, ""))} className="w-28 px-3 py-3 rounded-xl border-2 border-black bg-white text-black font-mono text-xl" />
            <button type="button" onClick={confirmed} className={`flex-1 px-4 py-3 rounded-xl font-bold ${form ? "bg-black text-white" : "border-2 border-gray-400 text-gray-600"}`}>{form ? "Confirmed" : "Confirmed without a code"}</button></div>
        </> : <button type="button" onClick={onClose} className="w-full px-5 py-3 rounded-xl bg-black text-white font-bold">Close</button>}
      </div>
    </div>
  );
}
