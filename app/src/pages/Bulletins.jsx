import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Ban, Check, ChevronDown, ChevronRight, Megaphone, Plus, Printer, RadioTower, Replace } from "lucide-react";
import { db } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { now } from "@/lib/clock";
import { useEvent } from "@/components/EventContext";
import NetNote, { FromNet } from "@/components/NetNote";
import { RichView } from "@/components/RichView";
import { endOf, HOW, notRead, stationsToTell, stillCounts, whoHas } from "@/lib/bulletins";
import { formatEventDateTime } from "@/lib/eventTime";
import { useAccess } from "@/lib/mode";
import { useOutbox } from "@/lib/outbox";
import { bulletinList, bulletinsPaper, bulletinTime } from "@/lib/paperForms";
import { openPrint } from "@/lib/safeHtml";
import { enterOther } from "@/lib/sightings";
import { steady } from "@/lib/steady";
import { stationIn, useWho } from "@/lib/who";

export const PRIORITIES = ["Routine", "Welfare", "Priority", "Emergency"];
const BADGE = { Routine: "bg-gray-800 text-gray-400", Welfare: "bg-blue-500/15 text-blue-400", Priority: "bg-amber-500/15 text-amber-400", Emergency: "bg-red-500/15 text-red-400" };
const button = "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap disabled:opacity-40";
const gray = `${button} bg-gray-800 hover:bg-gray-700 text-gray-200`;

/** Everything in a bulletin that somebody may look for. */
const wordsOf = (b) => [b.message_number && `#${b.message_number}`, b.subject, b.from_name, b.to, b.approved_by, String(b.message || "").replace(/<[^>]*>/g, " ")].join(" ").toLowerCase();

/** Which stations have it, and for net control a button for each one that it was read to. */
function Told({ b, stations, acks, waiting, tz, netControl, onTold, onUndo }) {
  const { told, open } = whoHas(b, stations, acks, waiting);
  if (!told.length && !(stillCounts(b) && open.length)) return null;
  return (
    <div data-told className="rounded-lg border border-gray-800 p-3 space-y-2 text-sm">
      {told.length > 0 && <p className="text-gray-400">Have it: {told.map(({ station, ack }, i) => <span key={station.id} title={HOW[ack.how]}>{i > 0 && ", "}<span className="text-emerald-400">{station.name}</span> <span className="text-xs text-gray-500">({ack.waiting ? "not sent yet" : [{ device: "ACK", voice: "radio", text: "text" }[ack.how], ack.by, formatEventDateTime(ack.at, tz)].filter(Boolean).join(", ")})</span>{netControl && ack.id && ack.how === "voice" && <button type="button" onClick={() => onUndo(ack)} aria-label={`${station.name} does not have it after all`} className="ml-1 text-xs text-gray-400 underline">undo</button>}</span>)}</p>}
      {stillCounts(b) && open.length > 0 && (
        <div className="text-gray-400">{netControl ? "No answer yet. Press a station when you have read it to them on the radio:" : "No answer yet:"}{" "}
          {netControl ? <span className="mt-2 flex flex-wrap gap-2">{open.map((s) => <button key={s.id} type="button" data-read-to={s.id} onClick={() => onTold(b, s, "voice")} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/20"><RadioTower className="w-3.5 h-3.5" /> {s.name}</button>)}</span>
            : <span className="text-amber-400">{open.map((s) => s.name).join(", ")}</span>}
        </div>)}
    </div>);
}

/** Withdraw a bulletin. It stays in the list, marked. */
function Withdraw({ b, event, onClose }) {
  const [why, setWhy] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const me = useWho();
  const go = async () => {
    setBusy(true); setError("");
    try {
      await db.bulletins.update(b.id, { withdrawn_at: now().toISOString(), withdrawn_by: me.callsign || "Net Control", withdrawn_why: why.trim() });
      await db.eventLogs.create({ event_id: event.id, type: "system_event", priority: b.priority || "Routine", message_type: "General", content: `Bulletin Withdrawn: "${b.subject}"${b.message_number ? ` [#${b.message_number}]` : ""}, by ${me.callsign || "net control"}${why.trim() ? `: ${why.trim()}` : ""}` });
      onClose();
    } catch (err) { setError(`Not finished. ${err?.status ? err.message : "The connection was lost. Try again when it is back."}`); setBusy(false); }
  };
  return (
    <div data-withdraw className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 space-y-2">
      <label className="block text-sm text-gray-300">Why is it withdrawn?<input autoFocus value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} placeholder="Stations see this" className="mt-1 w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white" /></label>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2"><button type="button" disabled={busy} onClick={go} className={`${button} bg-red-500/20 text-red-300 hover:bg-red-500/30`}><Ban className="w-4 h-4" /> Withdraw</button><button type="button" onClick={onClose} className={gray}>Cancel</button></div>
    </div>);
}

function List({ event }) {
  const { mode, canEdit } = useAccess(), me = useWho(), { entries } = useOutbox(), [ending, setEnding] = useState("");
  const [acks, setAcks] = useState([]), [stations, setStations] = useState([]), [note, setNote] = useState("");
  const tz = event.timezone || "America/Phoenix", offline = useOffline(), [params, setParams] = useSearchParams(), open = params.get("open") || "";
  const [all, setAll] = useState(null), [error, setError] = useState(""), [search, setSearch] = useState(""), [priority, setPriority] = useState("");
  useEffect(() => {
    let gone = false;
    const load = () => Promise.all([db.bulletins.filter({ event_id: event.id }, "-created_date"), db.bulletinAcks.filter({ event_id: event.id }), db.aideStations.filter({ event_id: event.id })]).then(([x, a, s]) => { if (!gone) { setAll(x); setAcks(a); setStations(s); setError(""); } }).catch(() => { if (!gone) setError("The bulletins could not be loaded. It is tried again when the connection is back."); });
    load();
    const refresh = steady(load), offs = [db.bulletins, db.bulletinAcks, db.aideStations].map((c) => c.subscribe(refresh));
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [event.id]);

  // what came by radio is not in the order of the list yet
  const sorted = useMemo(() => [...(all || [])].sort((a, b) => (a.created_date < b.created_date ? 1 : -1)), [all]);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean), shown = sorted.filter((b) => (!priority || (b.priority || "Routine") === priority) && words.every((w) => wordsOf(b).includes(w)));
  const filtered = shown.length !== sorted.length;

  // who has them
  const waiting = entries.filter((e) => e.kind === "ack" && e.eventId === event.id).map((e) => e.data), mine = stationIn(stations, me), toTell = stationsToTell(stations).length;
  const ours = new Set(notRead(sorted, [...acks, ...waiting.map((w) => ({ bulletin_id: w.bulletinId, station_id: w.stationId }))], mine?.id, stations).map((b) => b.id));
  const netControl = canEdit && mode !== "operator" && mode !== "crew";
  const tell = async (b, station, how) => {
    const r = await enterOther("ack", event.id, { bulletinId: b.id, stationId: station.id, how, label: b.message_number ? `#${b.message_number}` : `"${b.subject}"`, station_name: station.name }, me.callsign);
    setNote(r.refused ? `Not saved. ${r.refused}` : "");
  };
  const undo = (a) => db.bulletinAcks.delete(a.id).then(() => setNote(""), () => setNote("Not undone. Try again when the connection is back."));

  // a link from the log opens one of them
  const at = useRef(null), jumped = useRef("");
  useEffect(() => { if (open && at.current && jumped.current !== open) { jumped.current = open; at.current.scrollIntoView({ block: "center" }); } }, [open, all]);
  const toggle = (id) => { jumped.current = id; setParams(open === id ? {} : { open: id }, { replace: true }); };

  return (
    <div className="min-h-screen bg-gray-950 p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h1 className="text-2xl font-bold text-white">Bulletins</h1><p className="text-gray-500 text-sm mt-1">{event.name}{all ? ` · ${all.length} issued` : ""}</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!shown.length} onClick={() => openPrint(bulletinList(event, shown))} className={gray}><Printer className="w-4 h-4" /> Print list</button>
            <button type="button" disabled={!shown.length} onClick={() => openPrint(bulletinsPaper(event, shown))} className={gray}><Printer className="w-4 h-4" /> Print {filtered ? `these ${shown.length}` : "all"} as ICS 213</button>
            {offline ? <span className="edit-only self-center text-xs text-amber-400">Issuing one needs a connection</span>
              : <Link to="/IssueBulletin" className={`edit-only ${button} bg-cyan-500 hover:bg-cyan-400 text-gray-950`}><Plus className="w-4 h-4" /> Issue bulletin</Link>}
          </div>
        </div>
        <NetNote col="bulletins" event={event} />
        {(error || note) && <p role="alert" className="text-sm text-red-400">{error || note}</p>}
        {ours.size > 0 && <p data-unread className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{ours.size === 1 ? "One bulletin needs" : `${ours.size} bulletins need`} an ACK from {mine.name}. Read it, then press ACK.</p>}
        {sorted.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search bulletins" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search number, subject, sender, text" className="flex-1 min-w-[12rem] bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500/50" />
            <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none"><option value="">All priorities</option>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
          </div>)}
        {all === null && !error ? <p className="text-sm text-gray-500">Loading…</p> : all && !shown.length ? (
          <div className="text-center text-gray-600 py-16"><Megaphone className="w-10 h-10 mx-auto mb-3 opacity-30" /><p className="text-sm">{sorted.length ? "No bulletin matches this." : "No bulletins were issued."}</p></div>
        ) : (
          <ul className="space-y-2">
            {shown.map((b) => {
              const on = open === b.id, Arrow = on ? ChevronDown : ChevronRight, end = endOf(b, sorted), has = whoHas(b, stations, acks, waiting), newer = sorted.find((x) => x.id === b.replaced_by);
              return (
                <li key={b.id} ref={on ? at : null} data-bulletin={b.id} className="bg-gray-900 border border-gray-800 rounded-xl">
                  <button type="button" aria-expanded={on} onClick={() => toggle(b.id)} className="w-full flex items-start gap-3 px-4 py-3 text-left">
                    <Arrow className="w-4 h-4 mt-1 text-gray-500 flex-shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">{b.message_number && <span className="font-mono text-sm text-gray-400">#{b.message_number}</span>}<span className={`font-semibold break-words min-w-0 ${end ? "text-gray-500 line-through" : "text-white"}`}>{b.subject}</span>{end && <span data-ended className="px-2 py-0.5 rounded text-xs font-semibold bg-red-500/15 text-red-400">{end}</span>}<span className={`px-2 py-0.5 rounded text-xs font-medium ${BADGE[b.priority] || BADGE.Routine}`}>{b.priority || "Routine"}</span></span>
                      <span className="block text-xs text-gray-500 mt-1">{[bulletinTime(b, tz), b.from_name && `from ${b.from_name}`, `to ${b.to || "All Operators"}`].filter(Boolean).join(" · ")}{!b.from_net && !end && toTell > 0 && <span data-count className={has.open.length ? "text-amber-400" : "text-emerald-400"}> · {has.open.length ? `${toTell - has.open.length} of ${toTell} stations have it` : "every station has it"}</span>} <FromNet row={b} tz={event.timezone} /></span>
                    </span>
                  </button>
                  {on && (
                    <div className="px-4 pb-4 sm:pl-11 space-y-3">
                      {end && <p data-why className="text-sm text-red-400">{end}{b.withdrawn_by ? ` by ${b.withdrawn_by}` : ""}{b.withdrawn_at ? `, ${formatEventDateTime(b.withdrawn_at, tz)}` : ""}{b.withdrawn_why ? `. ${b.withdrawn_why}` : ""}. Do not act on it.{newer && <> <button type="button" className="underline" onClick={() => toggle(newer.id)}>Open the newer one</button></>}</p>}
                      <div className="rounded-lg border border-gray-800 bg-gray-950 p-4"><RichView html={b.message} empty="No text." /></div>
                      <p className="text-xs text-gray-500">{[b.approved_by && `Approved by ${b.approved_by}`, `Issued ${formatEventDateTime(b.created_date, tz)}`, !b.from_net && (b.sent_count ? `e-mailed to ${b.sent_count} ${b.sent_count === 1 ? "operator" : "operators"}` : "not e-mailed")].filter(Boolean).join(" · ")}</p>
                      {b.reply && <p className="text-sm text-gray-300 whitespace-pre-line">Reply{b.reply_by ? ` from ${b.reply_by}` : ""}: {b.reply}</p>}
                      {!b.from_net && <Told b={b} stations={stations} acks={acks} waiting={waiting} tz={tz} netControl={netControl && !offline} onTold={tell} onUndo={undo} />}
                      {ending === b.id && !end && <Withdraw b={b} event={event} onClose={() => setEnding("")} />}
                      <div className="flex flex-wrap gap-2">
                        {ours.has(b.id) && <button type="button" data-ack onClick={() => tell(b, mine, "device")} className={`${button} bg-emerald-500 hover:bg-emerald-400 text-gray-950`}><Check className="w-4 h-4" /> ACK for {mine.name}</button>}
                        <button type="button" onClick={() => openPrint(bulletinsPaper(event, [b]))} className={gray}><Printer className="w-4 h-4" /> Print ICS 213</button>
                        {netControl && !offline && stillCounts(b) && ending !== b.id && <>
                          <Link to={`/IssueBulletin?replaces=${b.id}`} className={gray}><Replace className="w-4 h-4" /> Replace</Link>
                          <button type="button" onClick={() => setEnding(b.id)} className={gray}><Ban className="w-4 h-4" /> Withdraw</button></>}
                      </div>
                    </div>)}
                </li>);
            })}
          </ul>)}
      </div>
    </div>
  );
}

/** Every bulletin of the event, to read and to print. They are issued on IssueBulletin.jsx. */
export default function Bulletins() {
  const { activeEvent } = useEvent();
  return activeEvent ? <List key={activeEvent.id} event={activeEvent} /> : <div className="min-h-screen bg-gray-950 p-6 text-sm text-gray-500">Select an event.</div>;
}
