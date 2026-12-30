import { useEffect, useRef, useState } from "react";
import { Check, Clock, Loader2, Printer, X } from "lucide-react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import Outbox from "@/components/bibtracker/Outbox";
import { parseClock, sameEntry, sameRequest } from "@/lib/bulk";
import { now, startClock } from "@/lib/clock";
import { formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { discard, enter } from "@/lib/outbox";
import { FLAG_TEXT, newId, tracksInOut, typeLabel } from "@/lib/sightings";
import { relayForms } from "@/lib/relayForm";
import { openPrint } from "@/lib/safeHtml";
import { myCallsign } from "@/lib/useNcoTasks";

const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50 disabled:opacity-60";
const REQUESTS = ["SAG", "Food", "Water", "Medical", "Logistics", "Personnel", "Equipment", "Information", "Other"];
const MAIN = { bib: "bib", request: "item", message: "text" };        // a row without this is empty

const blank = (kind, before, inOut) => ({
  key: newId(), id: newId().slice(0, 15), kind, time: "", state: "",
  ...(kind === "bib" ? { type: before?.type || (inOut ? "In" : "Seen"), bib: "", comment: "" } : {}),
  ...(kind === "request" ? { code: "", type: before?.type || "Water", item: "", priority: "Routine", notes: "" } : {}),
  ...(kind === "message" ? { text: "", priority: "Routine" } : {}),
});
const isEmpty = (r) => !r[MAIN[r.kind]].trim();
const store = (id) => `ecs_bulk_${id}`;

/** What a station reads out over the radio, typed in one go, in the order of the list on the volunteer's phone. */
export default function BulkEntry() {
  const { activeEvent, activeEventId } = useEvent();
  return activeEvent ? <Sheet key={activeEventId} event={activeEvent} /> : <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;
}

function Sheet({ event }) {
  const tz = event.timezone || "America/Phoenix", inOut = tracksInOut(event);
  const fresh = () => ({ stationId: "", from: "", rows: ["request", "bib", "message"].map((k) => blank(k, null, inOut)) });
  // kept while the browser tab lives, so a wrong click does not lose half a list
  const [sheet, setSheet] = useState(() => { try { return JSON.parse(sessionStorage.getItem(store(event.id))) || fresh(); } catch { return fresh(); } });
  const [data, setData] = useState({ stations: [], operators: [], participants: [], updates: [], requests: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const box = useRef(null);
  const { stationId, from, rows } = sheet;

  useEffect(() => { try { sessionStorage.setItem(store(event.id), JSON.stringify(sheet)); } catch { /* private mode */ } }, [sheet, event.id]);
  useEffect(() => {
    startClock();
    let gone = false, timer = null;
    const E = { event_id: event.id };
    const load = async () => {
      try {
        const [stations, operators, participants, updates, requests] = await Promise.all([db.aideStations.filter(E, "sort_order"), db.operators.filter(E, "callsign"), db.participants.filter(E), stationId ? db.participantStatusUpdates.filter({ ...E, aide_station_id: stationId }) : [], db.resourceRequests.filter(E)]);
        if (!gone) setData({ stations, operators, participants, updates, requests });
      } catch { /* no connection: the checks use what is there */ }
    };
    load();
    const refresh = () => { clearTimeout(timer); timer = setTimeout(load, 500); };
    const offs = [db.aideStations, db.operators, db.participants, db.participantStatusUpdates, db.resourceRequests].map((c) => c.subscribe(refresh));
    return () => { gone = true; clearTimeout(timer); offs.forEach((f) => f()); };
  }, [event.id, stationId]);

  const station = data.stations.find((s) => s.id === stationId), t = now().getTime();
  const at = (r) => parseClock(r.time, tz, t);
  const locked = (r) => r.state === "saved" || r.state === "waiting";
  const open = rows.filter((r) => !isEmpty(r) && !locked(r));
  const patch = (key, v) => setSheet((s) => ({ ...s, rows: s.rows.map((r) => (r.key === key ? { ...r, ...v } : r)) }));
  // at once: whoever types fast must not end up in the wrong row
  const focus = (key, name) => box.current?.querySelector(`[data-row="${key}"] [name="${name}"]`)?.focus();

  /** Every list ends with an empty row, made as soon as the last one is used. */
  const edit = (r, name, value) => setSheet((s) => {
    // a changed type also goes to the empty rows below, or the next bib is logged as something else
    const from = s.rows.findIndex((x) => x.key === r.key);
    const next = s.rows.map((x, i) => (i === from ? { ...x, [name]: value, state: "", note: "" } : name === "type" && i > from && x.kind === r.kind && isEmpty(x) ? { ...x, type: value } : x)), mine = next.filter((x) => x.kind === r.kind), last = mine[mine.length - 1];
    return { ...s, rows: isEmpty(last) && !locked(last) ? next : [...next, blank(r.kind, last, inOut)] };
  });
  const onKey = (r) => (e) => {
    if (e.key !== "Enter" || e.target.tagName === "SELECT") return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { save(); return; }
    const mine = rows.filter((x) => x.kind === r.kind), next = mine[mine.indexOf(r) + 1];
    if (next) focus(next.key, r.kind === "request" ? "code" : MAIN[r.kind]);
  };
  const remove = (r) => setSheet((s) => { const left = s.rows.filter((x) => x.key !== r.key); return { ...s, rows: left.some((x) => x.kind === r.kind && isEmpty(x)) ? left : [...left, blank(r.kind, r, inOut)] }; });

  /** What to know about a row before it is saved: { text, stop: true when it cannot be saved, skip: true when it is left out unless asked for }. */
  const check = (r) => {
    if (isEmpty(r) || locked(r)) return null;
    const when = at(r);
    if (!r.time.trim()) return { text: "Time?", stop: true, quiet: true };
    if (!when) return { text: "Not a time. Type 1005 or 10:05.", stop: true };
    const day = formatEventTime(new Date(t).toISOString(), tz, false) < formatEventTime(new Date(when).toISOString(), tz, false) ? `Yesterday, ${formatEventDateTime(new Date(when).toISOString(), tz, false)}. ` : "";
    if (r.kind === "bib") {
      const old = station && sameEntry({ ...r, at: when }, stationId, data.updates);
      if (old) return { text: `Already logged at ${formatEventTime(old.timestamp, tz, false)}${old.recorded_by ? ` by ${old.recorded_by}` : ""}.`, skip: true };
      const p = data.participants.find((x) => x.bib_number.toUpperCase() === r.bib.trim().toUpperCase());
      if (!p) return { text: `${day}New bib: not in this event yet.` };
      if (p.status && p.status !== "Active") return { text: `${day}Already marked ${typeLabel(p.status)}.` };
    }
    if (r.kind === "request") {
      const old = station && sameRequest({ ...r, at: when }, station.name, data.requests);
      if (old) return { text: `Looks like: ${old.item}, ${formatEventTime(old.made_at || old.created_date, tz, false)}, ${old.status}.`, skip: true };
    }
    return day ? { text: day } : null;
  };
  const skipped = open.filter((r) => check(r)?.skip && !r.anyway), bad = open.filter((r) => check(r)?.stop), ready = open.filter((r) => !skipped.includes(r) && !bad.includes(r));

  // A row keeps its id, so one that was sent but not answered is not made twice.
  const make = async (collection, record) => {
    try { await collection.create(record); }
    catch (e) { if (e?.status === 400 && (await collection.get(record.id).catch(() => null))) return; throw e; }
  };
  const save = async () => {
    if (busy) return;
    if (!station) { setMessage("Choose the station first."); return; }
    if (bad.length) { setMessage(`${bad.length} ${bad.length === 1 ? "row needs" : "rows need"} a time.`); focus(bad[0].key, "time"); return; }
    if (!ready.length) return;
    setBusy(true); setMessage("");
    const by = from.trim().toUpperCase(), order = { request: 0, bib: 1, message: 2 };
    let failed = 0;
    for (const r of [...ready].sort((a, b) => order[a.kind] - order[b.kind] || at(a) - at(b))) {
      patch(r.key, { state: "saving" });
      const when = new Date(at(r)).toISOString();
      try {
        if (r.kind === "bib") {
          const res = await enter({ clientId: r.id, eventId: event.id, callsign: by || myCallsign(), bib: r.bib.trim(), type: r.type, stationId, stationName: station.name, comment: r.comment.trim(), at: when });
          if (res.refused) { discard(r.id); throw new Error(res.refused); }
          patch(r.key, res.waiting ? { state: "waiting", note: "Stored on this device, not sent yet." } : { state: "saved", note: FLAG_TEXT[res.result.flag] || "" });
        } else {
          if (r.kind === "request") await make(db.resourceRequests, { id: r.id, event_id: event.id, type: r.type, item: r.item.trim(), priority: r.priority, status: "Pending", station_name: station.name, requested_by: by, notes: r.notes.trim(), made_at: when, relay_code: r.code.trim().toUpperCase() });
          else await make(db.eventLogs, { id: r.id, event_id: event.id, type: "communication", from_callsign: by, from_station: station.name, to_station: "Net Control", priority: r.priority, message_type: "General", content: `[${formatEventTime(when, tz, false)}] ${r.text.trim()}`, acknowledged: true, acknowledged_by: myCallsign().toUpperCase() || "Net Control" });
          patch(r.key, { state: "saved", note: "" });
        }
      } catch (e) { failed++; patch(r.key, { state: "failed", note: `Not saved. ${e?.status ? e.message : "No connection. Try again."}` }); }
    }
    setBusy(false);
    setMessage(failed ? `${failed} not saved. Press Save again when the connection is back.` : "");
  };
  const print = (which) => { if (which) openPrint(relayForms(event, which === "this" ? [station] : which === "all" ? data.stations.filter((s) => s.status !== "Closed") : [], inOut)); };
  const clear = () => {
    if (open.length && !confirm(`${open.length} ${open.length === 1 ? "row is" : "rows are"} not saved. Clear everything?`)) return;
    setSheet(fresh()); setMessage("");
  };

  const input = (r, name, label, className, more = {}) => <input name={name} aria-label={label} placeholder={label} value={r[name]} disabled={busy || locked(r)} autoComplete="off" onChange={(e) => edit(r, name, e.target.value)} onKeyDown={onKey(r)} className={`${field} ${className}`} {...more} />;
  const select = (r, name, label, options, className) => <select name={name} aria-label={label} value={r[name]} disabled={busy || locked(r)} onChange={(e) => edit(r, name, e.target.value)} className={`${field} ${className}`}>{options.map((o) => <option key={o} value={o}>{typeLabel(o)}</option>)}</select>;
  const time = (r) => input(r, "time", "Time", "w-20 font-mono", { inputMode: "numeric", maxLength: 5 });
  const CELLS = {
    request: (r) => <>{input(r, "code", "Code", "w-20 font-mono uppercase", { maxLength: 10 })}{select(r, "type", "Type", REQUESTS, "w-32")}{input(r, "item", "What do they need?", "flex-1 min-w-[12rem]")}{select(r, "priority", "Priority", ["Routine", "Urgent", "Emergency"], "w-28")}{time(r)}{input(r, "notes", "Notes", "flex-1 min-w-[8rem]")}</>,
    bib: (r) => <>{select(r, "type", "Entry", [...(inOut ? ["In", "Out"] : ["Seen"]), "DNF", "DNS", "Completed"], "w-24")}{input(r, "bib", "Bib", "w-24 font-mono")}{time(r)}{input(r, "comment", "Comment", "flex-1 min-w-[10rem]")}</>,
    message: (r) => <>{input(r, "text", "Message", "flex-1 min-w-[14rem]")}{select(r, "priority", "Priority", ["Routine", "Welfare", "Priority", "Emergency"], "w-28")}{time(r)}</>,
  };
  const showRow = (r) => {
    const c = check(r), note = r.note || c?.text, saved = r.state === "saved";
    return (
      <div key={r.key} data-row={r.key} data-kind={r.kind} data-state={r.state} className={`flex flex-wrap items-center gap-2 px-4 py-2 ${saved ? "opacity-70" : ""}`}>
        {CELLS[r.kind](r)}
        <span className="w-8 flex justify-center">
          {r.state === "saving" ? <Loader2 className="w-4 h-4 animate-spin text-gray-400" /> : saved ? <Check aria-label="Saved" className="w-4 h-4 text-emerald-400" /> : r.state === "waiting" ? <Clock aria-label="Waiting" className="w-4 h-4 text-amber-400" />
            : !isEmpty(r) && <button type="button" tabIndex={-1} title="Remove this row" onClick={() => remove(r)} className="p-1.5 text-gray-600 hover:text-white"><X className="w-4 h-4" /></button>}
        </span>
        {note && !(c?.quiet && !message) && <p className={`w-full text-xs ${r.state === "failed" || c?.stop ? "text-red-400" : "text-amber-400"}`}>{note}{c?.skip && <label className="ml-2 inline-flex items-center gap-1.5 text-gray-300"><input type="checkbox" checked={!!r.anyway} onChange={(e) => patch(r.key, { anyway: e.target.checked })} className="accent-cyan-500" /> Save it anyway</label>}</p>}
      </div>
    );
  };
  const section = (kind, title, hint) => (
    <section data-section={title} className="bg-gray-900 border border-gray-800 rounded-xl py-3">
      <div className="px-4 pb-1 flex flex-wrap items-baseline gap-x-3"><h2 className="text-sm font-semibold text-white">{title}</h2><span className="text-xs text-gray-500">{hint}</span></div>
      {rows.filter((r) => r.kind === kind).map(showRow)}
    </section>
  );
  const button = <button onClick={save} disabled={busy || !open.length} className="flex items-center gap-2 px-5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm whitespace-nowrap">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save {ready.length || ""}</button>;

  return (
    <div ref={box} className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[13rem]"><h1 className="text-2xl font-bold text-white">Bulk Entry</h1><p className="text-gray-500 text-sm mt-1">For a station that reads its list over the radio</p></div>
          <select aria-label="Print blank forms" value="" onChange={(e) => print(e.target.value)} className={`${field} w-44`}>
            <option value="">Print blank form</option>
            {station && <option value="this">For {station.name}</option>}
            <option value="all">One for each station</option>
            <option value="blank">Without a station</option>
          </select>
          <button onClick={clear} disabled={busy} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Clear</button>{button}
        </div>
        <Outbox tz={tz} />
        <div className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-gray-400">
          <label className="flex items-center gap-2">Station <select aria-label="Station" value={stationId} disabled={busy} onChange={(e) => { const id = e.target.value; setSheet((s) => ({ ...s, stationId: id })); setMessage(""); }} className={`${field} ${message && !station ? "border-red-500" : ""} max-w-[14rem]`}><option value="">Choose a station</option>{data.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="flex items-center gap-2">Read by <input aria-label="Read by" list="bulk-callsigns" placeholder="Callsign" value={from} maxLength={40} disabled={busy} onChange={(e) => { const v = e.target.value.toUpperCase(); setSheet((s) => ({ ...s, from: v })); }} className={`${field} w-32`} /></label>
          <datalist id="bulk-callsigns">{data.operators.map((o) => <option key={o.id} value={o.callsign}>{o.full_name}</option>)}</datalist>
          <span className="text-xs text-gray-500">Times as 1005 or 10:05. Enter goes to the next row, Ctrl+Enter saves.</span>
        </div>
        {message && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{message}</p>}
        {section("request", "Requests", "The code is on the volunteer's screen, if they have one")}
        {section("bib", "Bibs", "The entry type carries over to the next row")}
        {section("message", "Messages", "Anything else, for the log")}
        <div className="flex items-center justify-end gap-4 text-xs text-gray-500">{skipped.length > 0 && <span className="text-amber-400">{skipped.length} left out: probably here already</span>}{button}</div>
      </div>
    </div>
  );
}
