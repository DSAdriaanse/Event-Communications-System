import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { db, fetchRows, makeStationUpdate, stationReports } from "@/api/ecs";
import CarryText from "@/components/CarryText";
import { useEvent } from "@/components/EventContext";
import { now, startClock } from "@/lib/clock";
import { formatEventDateTime } from "@/lib/eventTime";
import { namesIn } from "@/lib/exchange";
import { steady } from "@/lib/steady";
import { changes, stateFor, updateRef, writeUpdate } from "@/lib/update";
import { watchAll, withoutSkipped } from "@/lib/watch";
import { useWho } from "@/lib/who";

const card = "bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3";
const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const WHAT = [["BUL", "bulletin", "bulletins"], ["MSG", "message", "messages"], ["GOT", "confirmed sheet", "confirmed sheets"], ["REQ", "of its requests", "of its requests"], ["CUT", "closing time", "closing times"], ["ASG", "assignment", "assignments"], ["FRQ", "frequency", "frequencies"]];

/** Net control's answer to a station without internet: what it needs to know, as a text or a file to send over the radio. */
export default function StationUpdates() {
  const { activeEvent, activeEventId, races } = useEvent();
  return activeEvent ? <Updates key={activeEventId} event={activeEvent} races={races} /> : <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;
}

function Updates({ event, races }) {
  const tz = event.timezone || "America/Phoenix", me = useWho(), [params, setParams] = useSearchParams(), stationId = params.get("station") || "";
  const [data, setData] = useState(null);
  const [made, setMade] = useState({ id: "", list: [] });
  const [chosen, setChosen] = useState({});            // { base, everyone } set by hand for this station
  const [open, setOpen] = useState(0);                 // the update that is shown
  const [state, setState] = useState(null);            // { base, value }: what the station had at that update
  const [t, setT] = useState(() => now().getTime());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { startClock(); const i = setInterval(() => setT(now().getTime()), 15000); return () => clearInterval(i); }, []);
  useEffect(() => {
    let gone = false;
    const E = { event_id: event.id };
    const load = async () => {
      try {
        const [stations, participants, stops, requests, logs, assignments, frequencies, forms, bulletins] = await Promise.all([db.aideStations.filter(E), db.participants.filter(E), db.raceStops.filter(E, "position"), db.resourceRequests.filter(E), db.eventLogs.filter({ ...E, type: "communication" }, "-created_date", 1000), db.assignments.filter(E), db.frequencies.filter(E), db.relayForms.filter(E, "-at"), db.bulletins.filter(E)]);
        const { skipped } = await stationReports(event.id);
        if (!gone) { setData({ stations, participants: withoutSkipped(participants, skipped), stops, requests, logs, assignments, frequencies, forms, bulletins }); setT(now().getTime()); }
      } catch { /* no connection: what is here stays */ }
    };
    load();
    const refresh = steady(load, 1000), offs = [db.aideStations, db.participants, db.raceStops, db.resourceRequests, db.eventLogs, db.assignments, db.frequencies, db.relayForms, db.bulletins].map((c) => c.subscribe(refresh));
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [event.id]);
  useEffect(() => {
    if (!stationId) return;
    let gone = false;
    const load = () => fetchRows("station_updates", { event_id: event.id, station_id: stationId }, "-number", 20, "id,number,base,at,by,lines").then((list) => { if (!gone) setMade({ id: stationId, list }); }).catch(() => {});
    load();
    const off = db.stationUpdates.subscribe(load);
    return () => { gone = true; off(); };
  }, [event.id, stationId]);

  const station = data?.stations.find((s) => s.id === stationId), list = made.id === stationId ? made.list : [];
  // what the station says that it has, on its last message
  const said = station ? data.forms.find((f) => f.station_name === station.name && f.have > 0)?.have || 0 : 0;
  const base = chosen.base ?? (list.some((u) => u.number === said) ? said : 0), from = list.find((u) => u.number === base), baseId = from?.id, since = Date.parse(from?.at) || undefined;
  useEffect(() => {
    setState(null);
    if (!base) { setState({ base: 0, value: null }); return; }
    if (!baseId) return;
    let gone = false;
    fetchRows("station_updates", { id: baseId }, "", 1).then(([r]) => { if (!gone && r) setState({ base, value: r.state }); }).catch(() => { if (!gone) setError("Could not load the earlier update."); });
    return () => { gone = true; };
  }, [base, baseId]);
  const everyone = chosen.everyone ?? !!state?.value?.pos;

  const next = useMemo(() => (station ? stateFor({ ...data, station, races, rows: watchAll(data.participants, races, data.stops, t), everyone, since, tz, t }) : null), [data, station, races, everyone, since, tz, t]);
  const lines = next && state?.base === base ? changes(state.value, next, tz) : null;
  const names = lines && namesIn(lines.filter((l) => /^(BUL|MSG|REQ) /.test(l.text)).map((l) => ({ comment: l.text })), data.participants);
  const has = (k) => lines.some((l) => l.text.startsWith(`${k} `)), all = next ? Object.values(next.due) : [], maybe = all.filter((x) => x < 0).length, due = all.length - maybe;
  const parts = lines && [
    ...WHAT.flatMap(([k, one, many]) => { const n = ["BUL", "MSG", "GOT"].includes(k) ? lines.filter((l) => l.text.startsWith(`${k} `)).length : has(k) ? next[k].length : 0; return n ? [`${n} ${n === 1 ? one : many}`] : has(k) ? [`no ${many} anymore`] : []; }),
    ...(has("DUE") || has("MAYBE") || has("NEXT") || has("GONE") ? [`${base ? "changes to the " : ""}${due} ${due === 1 ? "participant" : "participants"} due there${maybe ? ` and ${maybe} not reported at the station before` : ""}`] : []), ...(has("POS") || has("NOPOS") ? ["last known positions"] : []),
  ];
  const make = async () => {
    setBusy(true); setError("");
    try {
      const { number, at } = await makeStationUpdate({ eventId: event.id, stationId, base, state: next, lines, callsign: me.callsign });
      setMade((m) => (m.list.some((u) => u.number === number) ? m : { id: stationId, list: [{ id: `new-${number}`, number, base, at, by: me.callsign, lines }, ...m.list] }));
      setOpen(number);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const pick = (id) => { setParams(id ? { station: id } : {}, { replace: true }); setChosen({}); setOpen(0); setError(""); };
  const shown = list.find((u) => u.number === open);

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div><h1 className="text-2xl font-bold text-white">Station Data Update (radio)</h1><p className="text-gray-500 text-sm mt-1">For a station without internet: what it needs to know, as text or a file to send over the radio. The station loads it on its Data Exchange page.</p></div>
        {error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>}
        <section className={card}>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-gray-400">
            <label className="flex items-center gap-2 min-w-0 max-w-full">For <select aria-label="For station" value={station ? stationId : ""} onChange={(e) => pick(e.target.value)} className={`${field} max-w-[15rem]`}><option value="">Choose a station</option>{(data?.stations || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            {station && <label className="flex items-center gap-2 min-w-0 max-w-full">Send <select aria-label="Starts from" value={base} onChange={(e) => setChosen({ ...chosen, base: Number(e.target.value) })} className={`${field} min-w-0 w-full max-w-[20rem]`}><option value={0}>everything</option>{list.map((u) => <option key={u.id} value={u.number}>only what changed since update {u.number}{u.number === said ? " (it has this one)" : ""}</option>)}</select></label>}
          </div>
          {station && <>
            <label className="flex items-start gap-2 text-sm text-gray-300"><input type="checkbox" checked={everyone} onChange={(e) => setChosen({ ...chosen, everyone: e.target.checked })} className="mt-1 accent-cyan-500" /><span>Also the last known position of every participant<span className="block text-xs text-gray-500">Without this, only the participants who are due at this station. It makes the text much longer.</span></span></label>
            {base > 0 && base !== said && <p data-unsure className="text-sm text-amber-400">Only if the station has update {base}. When you are not sure, send everything.</p>}
            {races.length === 0 && <p className="text-xs text-gray-500">This event has no race with a course, so there are no due times.</p>}
            {!lines ? <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading</p>
              : lines.length === 0 ? <p data-same className="flex items-center gap-2 text-sm text-emerald-400"><Check className="w-4 h-4" /> {base ? `Nothing changed since update ${base}.` : "There is nothing to tell this station yet."}</p>
              : <p data-contents className="text-sm text-gray-300">In it: {parts.join(", ")}. {lines.length} {lines.length === 1 ? "line" : "lines"}.</p>}
            {names?.length > 0 && <p data-names role="alert" className="flex items-start gap-2 text-sm text-amber-400"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>A bulletin, message or request in it has a participant&apos;s name: {names.slice(0, 5).map((p) => `${p.name} (bib ${p.bib})`).join(", ")}. On the air, a participant is only a bib number. Correct it there first.</span></p>}
            <button type="button" onClick={make} disabled={busy || !lines?.length} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Make update</button>
          </>}
        </section>
        {station && shown && (
          <section data-update={shown.number} className={card}>
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-semibold text-white">Update <span className="font-mono text-lg text-cyan-400">{updateRef(station, shown.number)}</span> {station.name}</h2><p className="text-xs text-gray-500">{formatEventDateTime(shown.at, tz, false)}, {shown.base ? `changes since ${shown.base}` : "everything"}</p></div>
            <CarryText key={shown.number} name={updateRef(station, shown.number)} count={shown.lines.length} write={(only) => writeUpdate({ ref: updateRef(station, shown.number), eventId: event.id, base: shown.base, tz, station: station.name, by: shown.by, lines: shown.lines, sentAt: shown.at, only })} />
            <p className="text-xs text-gray-500">The text is not secret, and nothing in it proves who sent it: if a station is in doubt, it asks by voice. If it asks for some lines again, put their numbers in &quot;Only lines&quot;. Its next message says which update it has.</p>
          </section>)}
        {station && list.length > 0 && (
          <section className={card} data-made><h2 className="text-sm font-semibold text-white">Updates for {station.name}</h2>
            <ul className="text-sm text-gray-400 space-y-1">{list.map((u) => <li key={u.id} className="flex flex-wrap items-center gap-x-3"><b className="font-mono text-white">{u.number}</b><span>{formatEventDateTime(u.at, tz, false)}</span><span>{u.base ? `changes since ${u.base}` : "everything"}</span>{u.by && <span>by {u.by}</span>}{u.number === said && <span className="text-emerald-400">the station has it</span>}<button type="button" onClick={() => setOpen(u.number === open ? 0 : u.number)} className="ml-auto underline text-gray-300 hover:text-white">{u.number === open ? "Hide" : "Show"}</button></li>)}</ul>
          </section>)}
      </div>
    </div>
  );
}
