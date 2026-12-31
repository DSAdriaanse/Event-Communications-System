import { steady } from "@/lib/steady";
import { useList } from "@/lib/site";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2, X } from "lucide-react";
import { db, saveRelayForm } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { isEarlierDay, parseClock, sameEntry, sameRequest } from "@/lib/bulk";
import { now, startClock } from "@/lib/clock";
import { isModuleEnabled, MODULE_LABELS } from "@/lib/modules";
import { formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { newId, tracksInOut, typeLabel } from "@/lib/sightings";
import { myCallsign } from "@/lib/useNcoTasks";

const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50 disabled:opacity-60";
const MAIN = { bib: "bib", request: "item", message: "text" };        // a row without this is empty

const blank = (kind, before, inOut) => ({
  key: newId(), id: newId().slice(0, 15), kind, time: "",
  ...(kind === "bib" ? { type: before?.type || (inOut ? "In" : "Seen"), bib: "", comment: "" } : {}),
  ...(kind === "request" ? { type: before?.type || "", item: "", priority: "Routine", notes: "" } : {}),
  ...(kind === "message" ? { text: "", priority: "Routine" } : {}),
});
const PAGE = { request: "ResourceRequests", bib: "BibTracker", message: "Communications" };        // where each part ends up
const isEmpty = (r) => !r[MAIN[r.kind]].trim();
const store = (id) => `ecs_bulk_${id}`;

/**
 * What a station reads out over the radio: one paper form or one sheet on a phone, typed in and saved as a whole. Then the page is blank
 * for the next one, with the confirmation code to read back, which the station writes on its form.
 */
export default function BulkEntry() {
  const { activeEvent, activeEventId } = useEvent();
  return activeEvent ? <Sheet key={activeEventId} event={activeEvent} /> : <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;
}

function Sheet({ event }) {
  const tz = event.timezone || "America/Phoenix", inOut = tracksInOut(event), types = useList("request_type");
  const fresh = () => ({ formId: newId(), stationId: "", from: "", code: "", last: null, rows: ["request", "bib", "message"].map((k) => blank(k, null, inOut)) });
  // kept while the browser tab lives, so a wrong click does not lose half a list
  const [sheet, setSheet] = useState(() => { try { return JSON.parse(sessionStorage.getItem(store(event.id))) || fresh(); } catch { return fresh(); } });
  const [data, setData] = useState({ stations: [], operators: [], participants: [], updates: [], requests: [], forms: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const box = useRef(null);
  const { stationId, from, code, last, rows } = sheet;

  useEffect(() => { try { sessionStorage.setItem(store(event.id), JSON.stringify(sheet)); } catch { /* private mode */ } }, [sheet, event.id]);
  useEffect(() => {
    startClock();
    let gone = false;
    const E = { event_id: event.id };
    const load = async () => {
      try {
        const [stations, operators, participants, updates, requests, forms] = await Promise.all([db.aideStations.filter(E, "sort_order"), db.operators.filter(E, "callsign"), db.participants.filter(E), stationId ? db.participantStatusUpdates.filter({ ...E, aide_station_id: stationId }) : [], db.resourceRequests.filter(E), db.relayForms.filter(E, "-at", 50)]);
        if (!gone) setData({ stations, operators, participants, updates, requests, forms });
      } catch { /* no connection: the checks use what is there */ }
    };
    load();
    const refresh = steady(load, 500);
    const offs = [db.aideStations, db.operators, db.participants, db.participantStatusUpdates, db.resourceRequests, db.relayForms].map((c) => c.subscribe(refresh));
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [event.id, stationId]);

  const station = data.stations.find((s) => s.id === stationId), t = now().getTime();
  const at = (r) => parseClock(r.time, tz, t);
  const open = rows.filter((r) => !isEmpty(r));
  const patch = (key, v) => setSheet((s) => ({ ...s, rows: s.rows.map((r) => (r.key === key ? { ...r, ...v } : r)) }));
  // at once: whoever types fast must not end up in the wrong row
  const focus = (key, name) => box.current?.querySelector(`[data-row="${key}"] [name="${name}"]`)?.focus();

  /** Every list ends with an empty row, made as soon as the last one is used. */
  const edit = (r, name, value) => setSheet((s) => {
    // a changed type also goes to the empty rows below, or the next bib is logged as something else
    const from = s.rows.findIndex((x) => x.key === r.key);
    const next = s.rows.map((x, i) => (i === from ? { ...x, [name]: value, note: "" } : name === "type" && i > from && x.kind === r.kind && isEmpty(x) ? { ...x, type: value } : x)), mine = next.filter((x) => x.kind === r.kind), last = mine[mine.length - 1];
    return { ...s, last: null, rows: isEmpty(last) ? next : [...next, blank(r.kind, last, inOut)] };
  });
  const onKey = (r) => (e) => {
    if (e.key !== "Enter" || e.target.tagName === "SELECT") return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { save(); return; }
    const mine = rows.filter((x) => x.kind === r.kind), next = mine[mine.indexOf(r) + 1];
    if (next) focus(next.key, MAIN[r.kind]);
  };
  const remove = (r) => setSheet((s) => { const left = s.rows.filter((x) => x.key !== r.key); return { ...s, rows: left.some((x) => x.kind === r.kind && isEmpty(x)) ? left : [...left, blank(r.kind, r, inOut)] }; });

  /** What to know about a row before it is saved: { text, stop: true when it cannot be saved, skip: true when it is left out unless asked for }. */
  const check = (r) => {
    if (isEmpty(r)) return null;
    const when = at(r);
    if (!r.time.trim()) return { text: "Time?", stop: true, quiet: true };
    if (!when) return { text: "Not a time. Type 1005 or 10:05.", stop: true };
    const day = isEarlierDay(when, t, tz) ? `Yesterday, ${formatEventDateTime(new Date(when).toISOString(), tz, false)}. ` : "";
    if (r.kind === "bib") {
      const old = station && sameEntry({ ...r, at: when }, stationId, data.updates);
      if (old) return { text: `Already logged at ${formatEventTime(old.timestamp, tz, false)}${old.recorded_by ? ` by ${old.recorded_by}` : ""}.`, skip: true };
      const p = data.participants.find((x) => x.bib_number.toUpperCase() === r.bib.trim().toUpperCase());
      if (!p) return { text: `${day}New bib: not in this event yet.` };
      if (p.status && p.status !== "Active") return { text: `${day}Already marked ${typeLabel(p.status)}.` };
    }
    if (r.kind === "request") {
      if (!r.type) return { text: "What type?", stop: true };
      const old = station && sameRequest({ ...r, at: when }, station.name, data.requests);
      if (old) return { text: `Looks like: ${old.item}, ${formatEventTime(old.made_at || old.created_date, tz, false)}, ${old.status}. It is saved and marked as a possible double.`, leave: true };
    }
    return day ? { text: day } : null;
  };
  const skipped = open.filter((r) => r.leave || (check(r)?.skip && !r.anyway)), bad = open.filter((r) => check(r)?.stop), ready = open.filter((r) => !skipped.includes(r) && !bad.includes(r));

  const save = async (again = false) => {
    if (busy) return;
    if (!station) { setMessage("Choose the station first."); return; }
    if (bad.length) { setMessage(`${bad.length} ${bad.length === 1 ? "row is" : "rows are"} not complete.`); focus(bad[0].key, bad[0].kind === "request" && !bad[0].type && at(bad[0]) ? "type" : "time"); return; }
    if (!ready.length) { if (skipped.length) setMessage("Everything on this form is here already."); return; }
    setBusy(true); setMessage("");
    let out;
    try {
      out = await saveRelayForm({ clientId: sheet.formId, eventId: event.id, stationId, readBy: from.trim(), callsign: myCallsign(), sheet: code.trim(), again,
        rows: ready.map((r) => ({ id: r.id, kind: r.kind, at: new Date(at(r)).toISOString(), ...(r.kind === "request" ? { type: r.type, item: r.item.trim(), priority: r.priority, notes: r.notes.trim() } : r.kind === "bib" ? { bib: r.bib.trim(), type: r.type, comment: r.comment.trim(), anyway: !!r.anyway } : { content: r.text.trim(), priority: r.priority }) })) });
    } catch (e) {
      const row = rows.find((r) => r.id === e.row);
      if (row) patch(row.key, { note: e.message });
      setMessage(row ? "Nothing is saved yet: one line cannot be saved." : `Nothing is saved yet. ${e.message} Do not read back a code. Your form stays here, press Save again.`);
      setBusy(false);
      return;
    }
    setBusy(false);
    if (out.received) {
      const o = out.received;
      if (confirm(`Sheet ${o.sheet} was entered before, at ${formatEventTime(o.at, tz, false)}: ${o.summary}, confirmation code ${o.code}.\n\nSave this as another form?`)) save(true);
      else setMessage(`Not saved. Sheet ${o.sheet} is here already: read back confirmation code ${o.code}.`);
      return;
    }
    setSheet({ ...fresh(), last: { station: station.name, code: out.code, summary: out.summary, skipped: skipped.length, review: out.review || 0 } });
    box.current?.scrollTo?.(0, 0); window.scrollTo(0, 0);
  };
  const clear = () => {
    if (open.length && !confirm(`${open.length} ${open.length === 1 ? "row is" : "rows are"} not saved. Clear everything?`)) return;
    setSheet(fresh()); setMessage("");
  };

  const input = (r, name, label, className, more = {}) => <input name={name} aria-label={label} placeholder={label} value={r[name]} disabled={busy} autoComplete="off" onChange={(e) => edit(r, name, e.target.value)} onKeyDown={onKey(r)} className={`${field} ${className}`} {...more} />;
  const select = (r, name, label, options, className) => <select name={name} aria-label={label} value={r[name]} disabled={busy} onChange={(e) => edit(r, name, e.target.value)} className={`${field} ${className}`}>{options.map((o) => <option key={o} value={o}>{typeLabel(o) || "Type"}</option>)}</select>;
  const time = (r) => input(r, "time", "Time", "w-20 font-mono", { inputMode: "numeric", maxLength: 5 });
  const CELLS = {
    request: (r) => <>{select(r, "type", "Type", ["", ...types], "w-32")}{input(r, "item", "What do they need?", "flex-1 min-w-[12rem]")}{select(r, "priority", "Priority", ["Routine", "Urgent", "Emergency"], "w-28")}{time(r)}{input(r, "notes", "Notes", "flex-1 min-w-[8rem]")}</>,
    bib: (r) => <>{select(r, "type", "Entry", [...(inOut ? ["In", "Out"] : ["Seen"]), "DNF", "DNS", "Completed"], "w-24")}{input(r, "bib", "Bib", "w-24 font-mono")}{time(r)}{input(r, "comment", "Comment", "flex-1 min-w-[10rem]")}</>,
    message: (r) => <>{input(r, "text", "Message", "flex-1 min-w-[14rem]")}{select(r, "priority", "Priority", ["Routine", "Welfare", "Priority", "Emergency"], "w-28")}{time(r)}</>,
  };
  const showRow = (r) => {
    const c = check(r), note = r.note || c?.text;
    return (
      <div key={r.key} data-row={r.key} data-kind={r.kind} className="flex flex-wrap items-center gap-2 px-4 py-2">
        {CELLS[r.kind](r)}
        <span className="w-8 flex justify-center">{!isEmpty(r) && <button type="button" tabIndex={-1} title="Remove this row" disabled={busy} onClick={() => remove(r)} className="p-1.5 text-gray-600 hover:text-white"><X className="w-4 h-4" /></button>}</span>
        {note && !(c?.quiet && !message) && <p className={`w-full text-xs ${r.note || c?.stop ? "text-red-400" : "text-amber-400"}`}>{note}{c?.skip && <label className="ml-2 inline-flex items-center gap-1.5 text-gray-300"><input type="checkbox" checked={!!r.anyway} onChange={(e) => patch(r.key, { anyway: e.target.checked })} className="accent-cyan-500" /> Save it anyway</label>}{c?.leave && <label className="ml-2 inline-flex items-center gap-1.5 text-gray-300"><input type="checkbox" checked={!!r.leave} onChange={(e) => patch(r.key, { leave: e.target.checked })} className="accent-cyan-500" /> Leave it out</label>}</p>}
      </div>
    );
  };
  const section = (kind, title, hint) => (
    <section data-section={title} className="bg-gray-900 border border-gray-800 rounded-xl py-3">
      <div className="px-4 pb-1 flex flex-wrap items-baseline gap-x-3"><h2 className="text-sm font-semibold text-white">{title}</h2><span className="text-xs text-gray-500">{hint}</span></div>
      {rows.filter((r) => r.kind === kind).map(showRow)}
    </section>
  );
  const off = Object.values(PAGE).filter((p) => !isModuleEnabled(event, p)).map((p) => MODULE_LABELS[p]);
  const button = <button onClick={() => save()} disabled={busy || !open.length} className="flex items-center gap-2 px-5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm whitespace-nowrap">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save form{ready.length ? ` (${ready.length})` : ""}</button>;

  return (
    <div ref={box} className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[13rem]"><h1 className="text-2xl font-bold text-white">Bulk Entry</h1><p className="text-gray-500 text-sm mt-1">For a station that reads its list over the radio</p></div>
          <button onClick={clear} disabled={busy} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Clear</button>{button}
        </div>
        {last && (
          <div role="status" data-confirmation={last.code} className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-5 py-4">
            <div><p className="text-xs text-emerald-400">Read back: confirmation code</p><p className="font-mono text-4xl font-bold text-white tracking-widest">{last.code}</p></div>
            <p className="flex-1 min-w-[12rem] text-sm text-gray-300"><Check className="inline w-4 h-4 text-emerald-400" /> <b className="text-white">{last.station}</b>: {last.summary} saved.{last.skipped ? ` ${last.skipped} left out, here already.` : ""}{last.review ? <> <Link to="/Review" className="font-semibold text-amber-400 underline">{last.review} to review</Link></> : null}<span className="block text-xs text-gray-500">The station writes the code on its form, or enters it on the phone. Ready for the next form.</span></p>
            <button type="button" onClick={() => setSheet((s) => ({ ...s, last: null }))} title="Hide" className="p-1.5 text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
          </div>
        )}
        <div className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-gray-400">
          <label className="flex items-center gap-2">Station <select aria-label="Station" value={stationId} disabled={busy} onChange={(e) => { const id = e.target.value; setSheet((s) => ({ ...s, stationId: id })); setMessage(""); }} className={`${field} ${message && !station ? "border-red-500" : ""} max-w-[14rem]`}><option value="">Choose a station</option>{data.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="flex items-center gap-2">Read by <input aria-label="Read by" list="bulk-callsigns" placeholder="Callsign" value={from} maxLength={40} disabled={busy} onChange={(e) => { const v = e.target.value.toUpperCase(); setSheet((s) => ({ ...s, from: v })); }} className={`${field} w-32`} /></label>
          <label className="flex items-center gap-2">Sheet code <input aria-label="Sheet code" placeholder="A7" value={code} maxLength={16} autoComplete="off" disabled={busy} onChange={(e) => { const v = e.target.value.toUpperCase(); setSheet((s) => ({ ...s, code: v })); }} className={`${field} w-28 font-mono`} /></label>
          <datalist id="bulk-callsigns">{data.operators.map((o) => <option key={o.id} value={o.callsign}>{o.full_name}</option>)}</datalist>
          <span className="text-xs text-gray-500">The sheet code is on a phone&apos;s sheet; leave it empty for a paper form. Times as 1005 or 10:05. Enter goes to the next row, Ctrl+Enter saves.</span>
        </div>
        {message && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{message}</p>}
        {/* the page always has the same parts as the paper form, so say it when one of them is not used in this event */}
        {off.length > 0 && <p data-modules-off className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{off.length === 1 ? "This module is" : "These modules are"} disabled for this event: <b>{off.join(", ")}</b>. What you enter here is still saved, but operators do not see {off.length === 1 ? "that page" : "those pages"}.</p>}
        {section("request", "Requests", "Routine unless they say urgent")}
        {section("bib", "Bibs", "The entry type carries over to the next row")}
        {section("message", "Messages", "Anything else, for the log")}
        <div className="flex items-center justify-end gap-4 text-xs text-gray-500">{skipped.length > 0 && <span className="text-amber-400">{skipped.length} left out: here already</span>}{button}</div>
        {data.forms.length > 0 && (
          <section data-section="Received" className="bg-gray-900 border border-gray-800 rounded-xl py-3">
            <h2 className="px-4 pb-2 text-sm font-semibold text-white">Received forms{data.forms.length === 50 ? " (latest 50)" : ""}</h2>
            <div className="overflow-x-auto"><table className="w-full text-sm text-left text-gray-300"><thead className="text-xs text-gray-500"><tr>{["Code", "Station", "Received", "Read by", "Entered by", "Sheet", "On it"].map((h) => <th key={h} className="font-normal px-4 py-1 whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>{data.forms.map((x) => <tr key={x.id} data-form={x.code} className="border-t border-gray-800/60"><td className="px-4 py-2 font-mono font-bold text-white">{x.code}</td><td className="px-4 py-2">{x.station_name}</td><td className="px-4 py-2 whitespace-nowrap">{formatEventDateTime(x.at, tz, false)}</td><td className="px-4 py-2">{x.read_by}</td><td className="px-4 py-2">{x.entered_by}</td><td className="px-4 py-2 font-mono whitespace-nowrap">{x.sheet}</td><td className="px-4 py-2">{x.summary}</td></tr>)}</tbody></table></div>
          </section>)}
      </div>
    </div>
  );
}
