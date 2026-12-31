import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, Copy, Download } from "lucide-react";
import { db, fetchPrefix } from "@/api/ecs";
import { onResync, useOffline } from "@/api/live";
import { useEvent } from "@/components/EventContext";
import Outbox from "@/components/bibtracker/Outbox";
import { formatEventDateTime } from "@/lib/eventTime";
import { MAX_ENTRIES, namesIn, numbers, writeMessage } from "@/lib/exchange";
import { confirmMessage, dropMessage, makeMessage, messagesOf, undoMessage } from "@/lib/handover";
import { useOutbox } from "@/lib/outbox";
import { isEmergency, preparePrefix, toRelay } from "@/lib/relay";
import { myCallsign } from "@/lib/useNcoTasks";

const card = "bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3";
const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const main = "inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950";
const other = "inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700";

/** For a station without internet: what is waiting here as a text or a file for net control, to send over the radio. */
export default function OfflineStation() {
  const { activeEvent, activeEventId } = useEvent();
  return activeEvent ? <Station key={activeEventId} event={activeEvent} /> : <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;
}

const whereOf = (e) => e.stationName || e.data?.station_name || e.data?.from_station || "";

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no https, or not allowed: the old way */ }
  const t = document.createElement("textarea");
  t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { t.remove(); }
}
function save(name, text) {
  const url = URL.createObjectURL(new Blob([text.replace(/\n/g, "\r\n")], { type: "text/plain" })), a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function Station({ event }) {
  const tz = event.timezone || "America/Phoenix", offline = useOffline(), { entries } = useOutbox();
  const [data, setData] = useState({ stations: [], participants: [] });
  const [picked, setPicked] = useState(() => localStorage.getItem("ecs_bib_station") || "");
  const [by, setBy] = useState(() => myCallsign().toUpperCase());
  const [error, setError] = useState("");
  const [, again] = useState(0);
  useEffect(() => {
    let gone = false;
    const load = () => Promise.all([db.aideStations.filter({ event_id: event.id }), db.participants.filter({ event_id: event.id })]).then(([stations, participants]) => { if (!gone) setData({ stations, participants }); }).catch(() => {});
    load();
    const off = onResync(load);
    return () => { gone = true; off(); };
  }, [event.id]);
  const mine = data.stations.find((s) => s.id === picked) || data.stations.find((s) => s.name === localStorage.getItem("ecs_station_name"));
  useEffect(() => { if (mine) preparePrefix(event.id, mine, fetchPrefix); }, [event.id, mine?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  // what was logged for no station in particular goes with the station chosen here
  const open = toRelay(entries.filter((e) => e.eventId === event.id)), groups = new Map();
  open.forEach((e) => { const st = data.stations.find((s) => s.name === whereOf(e)) || mine, k = st?.id || ""; groups.set(k, { st, list: [...(groups.get(k)?.list || []), e] }); });
  const onDevice = new Set(entries.map((e) => e.clientId));
  // a message whose entries have all gone out over the internet is not needed anymore
  const messages = messagesOf(event.id), waiting = messages.filter((m) => !m.form && m.lines.some((l) => l.ids.some((id) => onDevice.has(id)))), done = messages.filter((m) => m.form);
  const gone = messages.filter((m) => !m.form && !waiting.includes(m)).map((m) => m.sheet).join();
  useEffect(() => { if (gone) { messagesOf(event.id).filter((m) => gone.split(",").includes(m.sheet)).forEach(dropMessage); again((n) => n + 1); } }, [gone, event.id]);

  const make = (g) => {
    setError("");
    try { makeMessage({ eventId: event.id, tz, station: g.st, by, entries: g.list }); again((n) => n + 1); } catch { setError("This device has no room to store the message. Read the list out over the radio."); }
  };
  const ready = !open.length && !waiting.length;

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div><h1 className="text-2xl font-bold text-white">Offline Station</h1><p className="text-gray-500 text-sm mt-1">No internet at your station? Send what you logged to net control over the radio, as text or as a file: Winlink, VARA, fldigi, or a USB stick.</p></div>
        <Outbox event={event} stations={data.stations} />
        {error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>}
        <div className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-gray-400">
          <label className="flex items-center gap-2">My station <select aria-label="My station" value={mine?.id || ""} onChange={(e) => { const s = data.stations.find((x) => x.id === e.target.value); setPicked(e.target.value); if (s) { localStorage.setItem("ecs_bib_station", s.id); localStorage.setItem("ecs_station_name", s.name); } }} className={`${field} max-w-[15rem]`}><option value="">Choose a station</option>{data.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="flex items-center gap-2">Callsign <input aria-label="Callsign" value={by} maxLength={20} onChange={(e) => setBy(e.target.value.toUpperCase())} className={`${field} w-32`} /></label>
        </div>
        {ready && <p data-nothing className="flex items-start gap-2 text-sm text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3"><Check className="w-4 h-4 mt-0.5 flex-shrink-0" /> {offline ? "Nothing is waiting. Log bibs, requests and messages as usual; they show up here." : "Nothing is waiting. With a connection, everything goes to net control by itself."}</p>}

        {[...groups.entries()].map(([k, g]) => {
          const names = namesIn(g.list, data.participants), urgent = g.list.filter(isEmergency).length, n = Math.min(g.list.length, MAX_ENTRIES);
          return (
            <section key={k} data-to-send className={card}>
              <h2 className="text-sm font-semibold text-white">{g.st ? g.st.name : "Choose your station above"}: {g.list.length} {g.list.length === 1 ? "entry" : "entries"} for net control</h2>
              {urgent > 0 && <p className="flex items-start gap-2 text-sm font-semibold text-red-400"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /> {urgent === 1 ? "One is an emergency" : `${urgent} are emergencies`}. Call it in by voice now, do not wait for this.</p>}
              {names.length > 0 && <p data-names role="alert" className="flex items-start gap-2 text-sm text-amber-400"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>This text has a name in it: {names.slice(0, 5).map((p) => `${p.name} (bib ${p.bib})`).join(", ")}. On the air, a runner is only a bib number. Delete that entry above and enter it again with the bib.</span></p>}
              <p className="text-xs text-gray-500">Runners by bib number only. Do not write names in comments, requests or messages: the text is not secret.</p>
              <button type="button" className={main} disabled={!g.st} onClick={() => make(g)}>Make message{g.list.length > n ? ` with the first ${n}` : ""}</button>
            </section>
          );
        })}

        {waiting.map((m) => <Message key={m.sheet} m={m} by={by} left={m.lines.flatMap((l) => l.ids).filter((id) => onDevice.has(id)).length} onChange={() => again((n) => n + 1)} setError={setError} />)}
        {done.length > 0 && <section className={card} data-done><h2 className="text-sm font-semibold text-white">Net control has these</h2><ul className="text-sm text-gray-400 space-y-1">{done.map((m) => <li key={m.sheet}><b className="font-mono text-white">{m.sheet}</b> {m.station}, {formatEventDateTime(m.at, tz, false)}{m.form !== "-" ? `, confirmation ${m.form}` : ""}</li>)}</ul></section>}
        <p className="text-xs text-gray-500">To log: <Link className="underline" to="/BibTracker">Bib Tracker</Link>, <Link className="underline" to="/ResourceRequests">Resource Requests</Link>, <Link className="underline" to="/Communications">Communications Log</Link>. Everything also goes out over the internet when the connection is back; net control does not get it twice.</p>
      </div>
    </div>
  );
}

function Message({ m, by, left, onChange, setError }) {
  const [form, setForm] = useState("");
  const [only, setOnly] = useState("");
  const [said, setSaid] = useState("");
  const wanted = numbers(only).filter((n) => m.lines.some((l) => l.n === n));
  const text = writeMessage({ ...m, by: by || m.by, sentAt: m.at, only: wanted }), total = m.lines.flatMap((l) => l.ids).length;
  const tell = (s) => { setSaid(s); setTimeout(() => setSaid(""), 5000); };
  const act = (fn) => { try { fn(); onChange(); } catch { setError("This device has no room to store that."); } };
  return (
    <section data-message={m.sheet} className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-semibold text-white">Message <span className="font-mono text-lg text-cyan-400">{m.sheet}</span> {m.station}</h2><p className="text-xs text-gray-500">{total} {total === 1 ? "entry" : "entries"}, {m.lines.length} {m.lines.length === 1 ? "line" : "lines"}, {text.length} characters{left < total ? `. ${total - left} of them went over the internet meanwhile` : ""}</p></div>
      <pre data-text className="max-h-72 overflow-auto rounded-lg bg-gray-950 border border-gray-800 p-3 text-xs text-gray-200 whitespace-pre">{text}</pre>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={main} onClick={async () => tell(await copy(text) ? "Copied. Paste it in your radio program." : "Could not copy. Select the text above, or save it as a file.")}><Copy className="w-4 h-4" /> Copy text</button>
        <button type="button" className={other} onClick={() => { save(`ECS ${m.sheet}${wanted.length ? ` lines ${wanted.join("-")}` : ""}.txt`, text); tell("Saved. Attach it as it is."); }}><Download className="w-4 h-4" /> Save file</button>
        <label className="flex items-center gap-2 text-xs text-gray-400 ml-auto">Only lines <input aria-label="Only lines" placeholder="all" value={only} onChange={(e) => setOnly(e.target.value)} className={`${field} w-24`} /></label>
      </div>
      {said && <p role="status" className="text-sm text-emerald-400">{said}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-800 pt-3">
        <span className="text-sm text-gray-300 flex-1 min-w-[14rem]">Net control answers with a confirmation code. If it asks for some lines again, put their numbers in &quot;Only lines&quot;.</span>
        <input aria-label="Confirmation code" placeholder="Code" inputMode="numeric" maxLength={6} value={form} onChange={(e) => setForm(e.target.value.replace(/\D/g, ""))} className={`${field} w-24 font-mono`} />
        <button type="button" className={form ? main : other} disabled={!form} onClick={() => act(() => confirmMessage(m, form))}><Check className="w-4 h-4" /> Confirmed</button>
      </div>
      <button type="button" className="text-xs text-gray-500 hover:text-white underline" onClick={() => { if (confirm(`Take message ${m.sheet} back? Its entries can then be read out, or go in a new message.`)) act(() => undoMessage(m)); }}>Not sent, take it back</button>
    </section>
  );
}
