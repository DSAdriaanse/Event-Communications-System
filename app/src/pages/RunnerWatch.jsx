import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Timer } from "lucide-react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import RaceTag from "@/components/RaceTag";
import CheckDialog from "@/components/runners/CheckDialog";
import { now, startClock } from "@/lib/clock";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { formatPace } from "@/lib/pace";
import { duration, quietStations, watchAll } from "@/lib/watch";

const REASON = {
  unknown: (w, race) => (!race.start_time && !w.seen ? "The race has no start time" : !w.pace ? "No expected pace set for the race" : "Cannot be projected"),
  end: () => "At the last stop, not logged as finished",
};

/** Runners against the clock: who is overdue at the next station, and what net control did about it. */
export default function RunnerWatch() {
  const { activeEvent, activeEventId, races } = useEvent();
  const navigate = useNavigate();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const [data, setData] = useState(null);     // { participants, stops, stations, operators }
  const [t, setT] = useState(() => now().getTime());
  const [raceId, setRaceId] = useState("");
  const [open, setOpen] = useState(null);     // participant id in the check dialog
  const [stale, setStale] = useState(false);

  useEffect(() => { startClock(); const i = setInterval(() => setT(now().getTime()), 5000); return () => clearInterval(i); }, []);

  useEffect(() => {
    setData(null);
    if (!activeEventId) return;
    let gone = false, timer = null;
    const E = { event_id: activeEventId };
    const load = async () => {
      try {
        const [participants, stops, stations, operators] = await Promise.all([db.participants.filter(E), db.raceStops.filter(E, "position"), db.aideStations.filter(E), db.operators.filter(E)]);
        if (!gone) { setData({ participants, stops, stations, operators }); setStale(false); setT(now().getTime()); }
      } catch { if (!gone) setStale(true); }
    };
    load();
    const refresh = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    const offs = [db.participants, db.raceStops, db.aideStations].map((c) => c.subscribe(refresh));
    return () => { gone = true; clearTimeout(timer); offs.forEach((f) => f()); };
  }, [activeEventId]);

  const all = useMemo(() => (data ? watchAll(data.participants, races, data.stops, t) : []), [data, races, t]);
  if (!activeEventId) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;

  const rows = all.filter((r) => !raceId || r.p.race_id === raceId);
  const of = (...levels) => rows.filter((r) => levels.includes(r.w.level));
  const station = (id) => data.stations.find((s) => s.id === id)?.name || "deleted station";
  const day = (ms) => formatEventDate(new Date(ms).toISOString(), tz);
  const time = (ms) => (day(ms) === day(t) ? formatEventTime : formatEventDateTime)(new Date(ms).toISOString(), tz, false);
  const quiet = quietStations(rows);
  // never leave somebody out without saying so
  const watched = new Set(all.map((r) => r.p.id));
  const unwatched = data ? data.participants.filter((p) => (!p.status || p.status === "Active") && !watched.has(p.id)) : [];
  const selected = open && all.find((r) => r.p.id === open);

  const saved = (row) => (status) => {
    setOpen(null);
    if (status === "Needs help" && confirm(`Create a resource request for bib ${row.p.bib_number} now?`)) {
      navigate("/ResourceRequests", { state: { draft: { type: "Medical", priority: "Emergency", item: `Help for bib ${row.p.bib_number}${row.p.runner_name !== "Unknown" ? ` (${row.p.runner_name})` : ""}`, station_name: row.p.current_location_name || "", notes: row.w.next ? `Last seen at ${row.p.current_location_name || "the start"}, on the way to ${station(row.w.next.station_id)} (mile ${row.w.next.mile}).` : "" } } });
    }
  };

  // plain functions, not components: the list is redrawn every few seconds and a button must not be replaced under a finger
  const showRow = ({ p, race, w }, alert) => (
    <div key={p.id} data-bib={p.bib_number} data-level={w.level} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-4 py-3 border-t border-gray-800/60 items-center">
      <div className="min-w-0 grid gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)] items-start">
        <div className="flex items-center gap-2 min-w-0"><span className="font-mono font-bold text-cyan-400">{p.bib_number}</span><RaceTag race={race} races={races} /><span className="text-sm text-white truncate">{p.runner_name}</span></div>
        <div className="text-xs text-gray-400">
          {w.level === "in" ? <>In at <b className="text-gray-200">{p.current_location_name}</b> for {duration(t - w.since)}</>
            : !w.seen ? (w.from ? <>Not seen since the start, {time(w.from)}</> : "Not seen yet")
            : w.from ? <>{w.at && w.mile === w.at.mile ? <>{p.last_sighting_type === "Out" ? "Left" : "Seen at"} <b className="text-gray-200">{station(w.at.station_id)}</b></> : <>Seen near <b className="text-gray-200">mile {w.mile}</b></>} at {time(w.from)}</> : `Last at ${p.current_location_name || "?"}`}
        </div>
        <div className="text-xs text-gray-400">
          {w.due ? <>Due at <b className="text-gray-200">{station(w.next.station_id)}</b> (mi {w.next.mile}) {time(w.due)}{" "}
            <b className={{ overdue: "text-red-400", late: "text-amber-400" }[w.level] || (w.late > 0 ? "text-gray-200" : "text-gray-500")}>{w.late > 0 ? `${duration(w.late)} late` : `in ${duration(w.late)}`}</b>
            <span className="block text-gray-600">{formatPace(w.pace)}{w.estimated ? ", the race's expected pace" : " so far"}{w.skipped.length ? ` · ${w.skipped.map((s) => station(s.station_id)).join(", ")} will be closed` : ""}</span></>
            : w.level === "waiting" ? <>Starts {time(w.from)}</> : w.level === "in" ? <>Next: {station(w.next.station_id)} (mi {w.next.mile})</> : REASON[w.level]?.(w, race)}
        </div>
      </div>
      <button onClick={() => setOpen(p.id)} className={`px-3 py-2 rounded-lg text-xs font-semibold ${alert ? "bg-cyan-500 hover:bg-cyan-400 text-gray-950" : "bg-gray-800 hover:bg-gray-700 text-gray-300"}`}>Check</button>
      {p.check_status && (
        <p className={`col-span-2 text-xs rounded-lg px-3 py-1.5 ${w.level === "pinned" ? "bg-red-500/15 text-red-400 font-semibold" : "bg-gray-800 text-gray-300"}`}>
          {p.check_status}{p.check_until ? ` until ${time(Date.parse(p.check_until))}${Date.parse(p.check_until) <= t ? " (passed)" : ""}` : ""} · {p.check_by || "?"} at {time(Date.parse(p.check_at))}{p.check_comment ? ` · ${p.check_comment}` : ""}
        </p>
      )}
    </div>
  );

  const section = (title, hint, list, { color = "text-gray-300", alert, empty } = {}) => (list.length > 0 || empty) && (
    <section key={title} data-section={title} className={`bg-gray-900 border rounded-xl overflow-hidden ${alert && list.length ? "border-red-500/40" : "border-gray-800"}`}>
      <div className="px-4 py-3 flex flex-wrap items-baseline gap-x-3"><h2 className={`text-sm font-semibold ${color}`}>{title} ({list.length})</h2><span className="text-xs text-gray-600">{hint}</span></div>
      {list.length ? list.map((r) => showRow(r, alert)) : <p className="px-4 pb-4 text-sm text-gray-500">{empty}</p>}
    </section>
  );

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]"><h1 className="text-2xl font-bold text-white">Runner Watch</h1><p className="text-gray-500 text-sm mt-1">{activeEvent?.name}</p></div>
          {races.length > 1 && <select aria-label="Race" value={raceId} onChange={(e) => setRaceId(e.target.value)} className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
            <option value="">All races</option>{races.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
        </div>
        {stale && <p role="alert" className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">No connection. This list may be out of date.</p>}
        {unwatched.length > 0 && <p data-unwatched className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">Not watched, because they have no race or their race has no course: {unwatched.length} active bib{unwatched.length === 1 ? "" : "s"} ({unwatched.slice(0, 8).map((p) => p.bib_number).join(", ")}{unwatched.length > 8 ? ", …" : ""}).</p>}
        {data && rows.length === 0 && (
          <div className="py-14 text-center text-gray-500 text-sm space-y-2"><Timer className="w-8 h-8 mx-auto opacity-30" /><p>Nobody to watch.</p>
            <p className="text-xs text-gray-600 max-w-md mx-auto">Needs a race with a start time, a course and an expected pace, and bibs in that race that have not dropped or finished.</p></div>
        )}
        {data && rows.length > 0 && <>
          {quiet.map((q) => <p key={q.station_id} className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{q.count} runners are overdue at <b>{station(q.station_id)}</b>. The station may have stopped reporting: check with them first.</p>)}
          {section("Overdue", "Check on these runners", of("pinned", "overdue"), { color: "text-red-400", alert: true, empty: "Nobody is overdue." })}
          {section("Late", "Often just a nap on the trail", of("late"), { color: "text-amber-400" })}
          {section("Checked", "Back on the list when the time runs out", of("checked"))}
          {section("On the way", "Next arrivals first", of("ok", "waiting"))}
          {section("In a station", "Longest first", of("in"))}
          {section("Not projected", "", of("unknown", "end"))}
          <p className="text-xs text-gray-600 text-center">A reminder to check on people, not proof that somebody is safe or missing. It only knows what has been logged.</p>
        </>}
      </div>
      {selected && <CheckDialog key={open} row={selected} eventId={activeEventId} tz={tz} operators={data.operators} onClose={() => setOpen(null)} onSaved={saved(selected)} />}
    </div>
  );
}
