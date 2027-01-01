import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, Megaphone, Plus, Printer } from "lucide-react";
import { db } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { useEvent } from "@/components/EventContext";
import NetNote, { FromNet } from "@/components/NetNote";
import { RichView } from "@/components/RichView";
import { formatEventDateTime } from "@/lib/eventTime";
import { bulletinList, bulletinsPaper, bulletinTime } from "@/lib/paperForms";
import { openPrint } from "@/lib/safeHtml";
import { steady } from "@/lib/steady";

export const PRIORITIES = ["Routine", "Welfare", "Priority", "Emergency"];
const BADGE = { Routine: "bg-gray-800 text-gray-400", Welfare: "bg-blue-500/15 text-blue-400", Priority: "bg-amber-500/15 text-amber-400", Emergency: "bg-red-500/15 text-red-400" };
const button = "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap disabled:opacity-40";
const gray = `${button} bg-gray-800 hover:bg-gray-700 text-gray-200`;

/** Everything in a bulletin that somebody may look for. */
const wordsOf = (b) => [b.message_number && `#${b.message_number}`, b.subject, b.from_name, b.to, b.approved_by, String(b.message || "").replace(/<[^>]*>/g, " ")].join(" ").toLowerCase();

function List({ event }) {
  const tz = event.timezone || "America/Phoenix", offline = useOffline(), [params, setParams] = useSearchParams(), open = params.get("open") || "";
  const [all, setAll] = useState(null), [error, setError] = useState(""), [search, setSearch] = useState(""), [priority, setPriority] = useState("");
  useEffect(() => {
    let gone = false;
    const load = () => db.bulletins.filter({ event_id: event.id }, "-created_date").then((x) => { if (!gone) { setAll(x); setError(""); } }).catch(() => { if (!gone) setError("The bulletins could not be loaded. It is tried again when the connection is back."); });
    load();
    const refresh = steady(load), off = db.bulletins.subscribe(refresh);
    return () => { gone = true; refresh.stop(); off(); };
  }, [event.id]);

  // what came by radio is not in the order of the list yet
  const sorted = useMemo(() => [...(all || [])].sort((a, b) => (a.created_date < b.created_date ? 1 : -1)), [all]);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean), shown = sorted.filter((b) => (!priority || (b.priority || "Routine") === priority) && words.every((w) => wordsOf(b).includes(w)));
  const filtered = shown.length !== sorted.length;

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
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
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
              const on = open === b.id, Arrow = on ? ChevronDown : ChevronRight;
              return (
                <li key={b.id} ref={on ? at : null} data-bulletin={b.id} className="bg-gray-900 border border-gray-800 rounded-xl">
                  <button type="button" aria-expanded={on} onClick={() => toggle(b.id)} className="w-full flex items-start gap-3 px-4 py-3 text-left">
                    <Arrow className="w-4 h-4 mt-1 text-gray-500 flex-shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">{b.message_number && <span className="font-mono text-sm text-gray-400">#{b.message_number}</span>}<span className="text-white font-semibold break-words min-w-0">{b.subject}</span><span className={`px-2 py-0.5 rounded text-xs font-medium ${BADGE[b.priority] || BADGE.Routine}`}>{b.priority || "Routine"}</span></span>
                      <span className="block text-xs text-gray-500 mt-1">{[bulletinTime(b, tz), b.from_name && `from ${b.from_name}`, `to ${b.to || "All Operators"}`].filter(Boolean).join(" · ")} <FromNet row={b} tz={event.timezone} /></span>
                    </span>
                  </button>
                  {on && (
                    <div className="px-4 pb-4 sm:pl-11 space-y-3">
                      <div className="rounded-lg border border-gray-800 bg-gray-950 p-4"><RichView html={b.message} empty="No text." /></div>
                      <p className="text-xs text-gray-500">{[b.approved_by && `Approved by ${b.approved_by}`, `Issued ${formatEventDateTime(b.created_date, tz)}`, !b.from_net && (b.sent_count ? `e-mailed to ${b.sent_count} ${b.sent_count === 1 ? "operator" : "operators"}` : "not e-mailed")].filter(Boolean).join(" · ")}</p>
                      {b.reply && <p className="text-sm text-gray-300 whitespace-pre-line">Reply{b.reply_by ? ` from ${b.reply_by}` : ""}: {b.reply}</p>}
                      <button type="button" onClick={() => openPrint(bulletinsPaper(event, [b]))} className={gray}><Printer className="w-4 h-4" /> Print ICS 213</button>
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
