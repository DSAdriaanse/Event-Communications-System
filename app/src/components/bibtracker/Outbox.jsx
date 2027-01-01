import { stationIn, useWho } from "@/lib/who";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AlertTriangle, CloudOff, FileText, Radio, RefreshCw } from "lucide-react";
import { isModuleEnabled } from "@/lib/modules";
import RelaySheet from "@/components/bibtracker/RelaySheet";
import { fetchPrefix } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { setWorkOffline, useWorkOffline } from "@/api/workOffline";
import { confirmNeeded, flush, takeBack, tryAgain, useOutbox } from "@/lib/outbox";
import { isEmergency, mustAsk, offlineLevel, preparePrefix, toRelay } from "@/lib/relay";
import { typeLabel } from "@/lib/sightings";
import { formatEventTime } from "@/lib/eventTime";

const WHY = {
  offline: "No connection. They are sent when ECS is open and this phone is back in range.",
  signin: "Sign in again to send them.",
  event: "Some belong to another event. Sign in to that event to send them.",
};
const WARN = [
  "",
  "Keep a paper log too, and tell the radio operator that you are offline.",
  "Give the list to the radio operator now, or move to where there is a connection.",
];

/** One entry in words: [what, more]. */
function words(e) {
  if (!e.kind) return [`${e.bib} ${typeLabel(e.type)}`, [e.stationName, e.comment]];
  const d = e.data;
  if (e.kind === "request") return [`${d.type}: ${d.item}`, [d.station_name, d.priority !== "Routine" && d.priority]];
  if (e.kind === "check") return [`Check of bib ${d.bib}: ${d.status}`, [d.comment]];
  if (e.kind === "task") return [`Task done: ${d.label}`, [d.note]];
  if (e.kind === "ack") return [`Bulletin ${d.label || ""}: ${d.how === "voice" ? "read to them on the radio" : "ACK"}`, [d.station_name]];
  return [`${d.type === "note" ? "Note" : "Message"}: ${d.content}`, [d.from_callsign || d.from_station, d.priority && d.priority !== "Routine" && d.priority]];
}

/**
 * Entries that are on this device and not on the server yet. Shows nothing when there are none.
 * sheet: offer the list for the radio operator (at a station, not at net control); stations: of the event, for its code.
 */
export default function Outbox({ tz, event, stations, stationId, sheet = false, className = "" }) {
  const { entries, problem } = useOutbox();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [t, setT] = useState(Date.now);
  const offline = useOffline(), opened = useRef(""), here = useLocation().pathname;
  const me = useWho(), chosen = useWorkOffline() === "on";
  const zone = tz || event?.timezone;
  useEffect(() => { if (!entries.length) return; setT(Date.now()); const i = setInterval(() => setT(Date.now()), 15000); return () => clearInterval(i); }, [entries.length]);
  // the code for the sheet is handed out while there is a connection
  const mine = sheet && stations?.find((s) => s.id === (stationId || stationIn(stations, me)?.id || localStorage.getItem("ecs_bib_station")));
  useEffect(() => { if (mine && event?.id) preparePrefix(event.id, mine, fetchPrefix); }, [event?.id, mine?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const level = sheet ? offlineLevel(entries, event, t) : 0, left = toRelay(entries), handed = entries.filter((e) => e.handed && !e.relayed);
  // the last warning opens the sheet by itself, once for each batch
  const oldest = level === 2 ? left.reduce((a, b) => (a.queued <= b.queued ? a : b)).clientId : "";
  useEffect(() => { if (oldest && opened.current !== oldest && problem !== "") { opened.current = oldest; setReading(true); } }, [oldest, problem]);

  const page = reading && <RelaySheet tz={zone} eventId={event?.id} stations={stations} onClose={() => setReading(false)} />;
  if (!entries.length) return page || null;
  const refused = entries.filter((e) => e.refused), waiting = entries.length - refused.length;
  const urgent = entries.filter((e) => isEmergency(e) && !e.relayed && (e.refused || t - e.queued > 3000 || problem)), asks = entries.filter((e) => !e.refused && e.askedAt && mustAsk(e, t));
  const time = (e) => formatEventTime(e.at, zone, false);
  const drop = (e) => { if (confirm(`Delete ${e.kind ? `"${words(e)[0]}"` : `bib ${words(e)[0]}`}, ${time(e)}? It is not sent${e.tried && !["check", "task", "ack"].includes(e.kind) ? ", and taken back if it reached net control after all" : ""}.`)) takeBack(e); };
  const red = refused.length || level === 2;
  return (
    <div className={`space-y-2 ${className}`}>
      {urgent.map((e) => <p key={e.clientId} role="alert" data-not-sent className="flex items-start gap-3 rounded-xl bg-red-600 text-white font-bold px-4 py-3"><AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" /><span>NOT SENT. Use the radio now.<span className="block text-sm font-normal">{words(e)[0]}</span></span></p>)}
      {asks.map((e) => (
        <div key={e.clientId} data-still-needed className="rounded-xl bg-gray-900 border border-cyan-500/50 px-4 py-3">
          <p className="text-sm text-white font-semibold">Still needed? <span className="font-normal">{words(e)[0]}, from {time(e)}</span></p>
          <p className="text-xs text-gray-500 mt-0.5">Without an answer it is sent in a few minutes.</p>
          <div className="flex gap-2 mt-2"><button type="button" onClick={() => confirmNeeded(e.clientId)} className="px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-500 text-gray-950">Yes, send it</button><button type="button" onClick={() => drop(e)} className="px-4 py-2 rounded-lg text-xs font-semibold bg-gray-800 text-gray-300">No, delete it</button></div>
        </div>
      ))}
      <div data-outbox data-level={level} className={`rounded-xl border px-4 py-3 text-sm ${red ? "bg-red-500/10 border-red-500/40 text-red-400" : "bg-amber-500/10 border-amber-500/40 text-amber-400"}`}>
        <div className="flex items-center gap-3">
          <CloudOff className="w-4 h-4 flex-shrink-0" />
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex-1 min-w-0 text-left font-semibold">
            {waiting > 0 && <span className="block">{waiting} {waiting === 1 ? "entry" : "entries"} waiting on this {sheet ? "phone" : "device"}</span>}
            {refused.length > 0 && <span className="block">{refused.length} refused by the server</span>}
            <span className="block text-xs font-normal underline">{open ? "Hide" : "Show"} them</span>
          </button>
          {waiting > 0 && <button type="button" onClick={() => (chosen ? setWorkOffline(false) : flush())} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-current text-xs font-semibold"><RefreshCw className="w-3.5 h-3.5" /> {chosen ? "Go online" : "Send now"}</button>}
        </div>
        {level > 0 && <p data-warning className="font-semibold mt-2">{WARN[level]}</p>}
        {waiting > 0 && chosen && <p className="text-xs mt-2">You are working offline. They are sent when you go online.</p>}
        {waiting > 0 && !chosen && WHY[problem] && <p className="text-xs mt-2">{sheet ? WHY[problem] : WHY[problem].replace("this phone is back in range", "the connection is back")}</p>}
        {sheet && (left.length > 0 || entries.some((e) => e.relayed)) && <button type="button" onClick={() => setReading(true)} className={`mt-3 w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold ${left.length ? "bg-amber-400 text-gray-950" : "bg-gray-800 text-gray-300"}`}><Radio className="w-4 h-4" /> {left.length ? `Show radio operator (${left.length})` : "All read out over the radio"}</button>}
        {/* only on the pages of full ECS: the volunteer page has no way there */}
        {(left.length > 0 || handed.length > 0) && (offline || problem) && !["/VolunteerMobile", "/OfflineStation"].includes(here) && isModuleEnabled(event, "OfflineStation") && <Link to="/OfflineStation" data-as-text className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold bg-gray-800 text-gray-200"><FileText className="w-4 h-4" /> {left.length ? `Send as text or file (${left.length})` : `${handed.length} in a message, not confirmed yet`}</Link>}
        {open && (
          <ul className="mt-2 space-y-1.5 max-h-60 overflow-y-auto">
            {entries.map((e) => {
              const [what, more] = words(e);
              return (
                <li key={e.clientId} className="flex items-start gap-3 text-xs text-gray-300 bg-gray-900 rounded-lg px-3 py-2">
                  <span className="flex-1 min-w-0 break-words"><b className="text-white">{what}</b> {time(e)}{more.filter(Boolean).map((x) => ` · ${x}`).join("")}{e.relayed ? ` · ${e.handed ? "net control has it" : "read out"}${e.form ? `, confirmation ${e.form}` : ""}` : e.handed ? ` · in message ${e.sheet}` : ""}{e.refused && <span className="block text-red-400">{e.refused}</span>}</span>
                  {e.refused && <button type="button" onClick={() => tryAgain(e.clientId)} className="text-gray-400 hover:text-white underline">Try again</button>}
                  <button type="button" onClick={() => drop(e)} className="text-gray-500 hover:text-red-400 underline">Delete</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {page}
    </div>
  );
}
