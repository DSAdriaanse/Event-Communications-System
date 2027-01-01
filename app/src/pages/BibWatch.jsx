import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, Timer } from "lucide-react";
import { acceptSighting, db } from "@/api/ecs";
import { FLAG_TEXT, tracksInOut, typeLabel } from "@/lib/sightings";
import { useEvent } from "@/components/EventContext";
import RaceTag from "@/components/RaceTag";
import CheckDialog from "@/components/bibwatch/CheckDialog";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { formatPace } from "@/lib/pace";
import { doubtfulStarts, duration, quietStations, silentStations } from "@/lib/watch";
import { useWatch } from "@/lib/useWatch";
import { useOutbox } from "@/lib/outbox";
import Outbox from "@/components/bibtracker/Outbox";

/** "Mine, Black and 3 more" */
const listed = (names) => (names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

const REASON = {
  unknown: (w, race) => (!race.start_time && !w.seen ? "The race has no start time" : !w.pace ? "No expected pace set for the race" : "Cannot be projected"),
  end: () => "At the last stop, not logged as finished",
};

/** Bibs against the clock: who is overdue at the next station, and what net control did about it. */
export default function BibWatch() {
  const { activeEvent, activeEventId, races } = useEvent();
  const navigate = useNavigate();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const { data, all, t, stale } = useWatch(activeEventId, races);
  const [raceId, setRaceId] = useState("");
  const [open, setOpen] = useState(null);     // participant id in the check dialog

  if (!activeEventId) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;

  const rows = all.filter((r) => !raceId || r.p.race_id === raceId);
  const of = (...levels) => rows.filter((r) => levels.includes(r.w.level));
  const station = (id) => data.stations.find((s) => s.id === id)?.name || "deleted station";
  const day = (ms) => formatEventDate(new Date(ms).toISOString(), tz);
  const time = (ms) => (day(ms) === day(t) ? formatEventTime : formatEventDateTime)(new Date(ms).toISOString(), tz, false);
  const quiet = data ? quietStations(rows, 3, data.reports.stations, t) : [];
  const hushed = data ? silentStations(rows, data.reports.stations, t) : [];
  const { entries } = useOutbox(), unsent = (id) => entries.filter((e) => e.kind === "check" && e.data.participantId === id && !e.refused).pop();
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

  const odd = (p) => { const o = p.odd || { type: p.last_sighting_type, place: p.current_location_name, at: p.last_update_date }; return `${typeLabel(o.type)}${o.place ? ` at ${o.place}` : ""} ${time(Date.parse(o.at))}`; };
  const missed = (p) => (p.missed_gates || "").split(",").map((id) => data.stops.find((s) => s.id === id)).filter(Boolean).map((s) => station(s.station_id));
  const gateText = (g) => `${g.kind === "finish" ? "the finish" : station(g.stop.station_id)} closed at ${time(g.close)} without them`;
  const inOut = tracksInOut(activeEvent);
  /** Next station, next gate, finish: when they get there at their own pace, when it closes, and the pace it takes to be in time. */
  const planTable = (w) => {
    return (
      <table className="w-full text-left tabular-nums">
        <thead className="text-gray-600"><tr><th className="font-normal pr-2" /><th className="font-normal pr-2 w-[4.5rem] sm:w-24">{w.since ? "If leaving now" : "Expected"}</th><th className="font-normal pr-2 w-[4.5rem]">Closes</th><th className="font-normal w-[4.5rem]">Needs /mi</th></tr></thead>
        <tbody>
          {w.plan.map((g) => {
            const due = w.due && g.stop === w.next, over = g.close && (g.close <= t || (g.max && g.need > g.max));
            return (
              <tr key={g.kind} data-plan={g.kind} className="align-top">
                <td className="pr-2"><b className="text-gray-200">{g.kind === "finish" ? "Finish" : station(g.stop.station_id)}</b> <span className="text-gray-500 whitespace-nowrap">mi {g.stop.mile}</span></td>
                <td className={`pr-2 ${g.close && g.arrive > g.close ? "text-amber-400" : "text-gray-300"}`}>{g.arrive ? time(g.arrive) : "?"}
                  {due && <b className={`block ${{ overdue: "text-red-400", late: "text-amber-400" }[w.level] || (w.late > 0 ? "text-gray-200" : "text-gray-500 font-normal")}`}>{w.late > 0 ? `${duration(w.late)} late` : `in ${duration(w.late)}`}</b>}</td>
                <td className={`pr-2 ${g.close && g.close <= t ? "text-red-400" : ""}`}>{g.close ? time(g.close) : "–"}</td><td className={over ? "text-red-400 font-semibold" : ""}>{g.need ? formatPace(g.need, "") : g.close && g.close <= t ? "closed" : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };
  /** The pace behind the projection, and where it comes from. */
  const paceText = (p, race, w) => {
    const own = p.pace_mph ? `from mile ${p.pace_from} to ${p.pace_to}` : "";
    if (!w.estimated) return `${formatPace(w.pace)}, their own ${own}`;
    if (own) return `${formatPace(w.pace)}, the race's expected pace. Their own ${own}: ${formatPace(p.pace_mph)}`;
    const why = race.start_time && p.clock_mile > 0 ? ". Their own was too fast to count" : "";
    return (w.pace ? `${formatPace(w.pace)}, the race's expected pace` : "No expected pace set for the race") + why;
  };
  const settle = async (p, right) => {
    if (!right && !confirm(`Delete this entry of bib ${p.bib_number}: ${odd(p)}?`)) return;
    try { await (right ? acceptSighting(activeEventId, p.odd_id) : db.participantStatusUpdates.delete(p.odd_id)); }
    catch (e) { alert(e?.response?.message || e.message); }
  };
  const questioned = rows.filter((r) => r.p.odd_flag);
  // those the race does not know about yet come first, then the gate that closes first
  const behind = rows.filter((r) => r.w.behind).sort((a, b) => (a.p.check_status === "Race notified") - (b.p.check_status === "Race notified") || Math.min(...a.w.behind.map((g) => g.close)) - Math.min(...b.w.behind.map((g) => g.close)));
  const noLimit = data ? races.filter((r) => (!raceId || r.id === raceId) && !r.gate_mph && !r.finish_mph && data.stops.some((s) => s.race_id === r.id && s.cutoff)) : [];

  // plain functions, not components: the list is redrawn every few seconds and a button must not be replaced under a finger
  const showRow = ({ p, race, w }, alert, gate) => (
    <div key={p.id} data-bib={p.bib_number} data-level={w.level} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-4 py-3 border-t border-gray-800/60 items-start">
      <div className="min-w-0 grid gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] items-start">
        <div className="flex items-center gap-2 min-w-0"><span className="font-mono font-bold text-cyan-400">{p.bib_number}</span><RaceTag race={race} races={races} /><span className="text-sm text-white truncate">{p.runner_name}</span></div>
        <div className="text-xs text-gray-400">
          {w.since ? <>In at <b className="text-gray-200">{w.at ? station(w.at.station_id) : p.current_location_name}</b> for {duration(t - w.since)}</>
            : !w.seen ? (w.from ? <>{p.odd_flag ? "No entry that fits since the start" : "Not seen since the start"}, {time(w.from)}</> : "Not seen yet")
            : w.from ? <>{w.at && w.mile === w.at.mile ? <>{p.last_sighting_type === "Out" ? "Left" : "Seen at"} <b className="text-gray-200">{station(w.at.station_id)}</b></> : <>Seen near <b className="text-gray-200">mile {w.mile}</b></>} at {time(w.from)}</> : `Last at ${p.current_location_name || "?"}`}
          {p.odd_flag && <span className="block text-amber-400">Questioned: {odd(p)}</span>}
          {missed(p).length > 0 && <span className="block text-gray-500">Got to {missed(p).join(", ")} after closing time</span>}
        </div>
        <div className="text-xs text-gray-400">
          {gate && w.behind.filter((g) => !g.pace).map((g) => <p key={g.kind} className="text-red-400 font-semibold first-letter:uppercase">{gateText(g)}</p>)}
          {w.plan ? <>
            {planTable(w)}
            {w.leaveBy && w.since && <p className={w.leaveBy < t ? "text-red-400" : "text-gray-300"}>{w.leaveBy < t ? "Had to leave by" : "Leave by"} {time(w.leaveBy)} to make the gates</p>}
            <p className="text-gray-600">{paceText(p, race, w)}{w.plan.some((g) => g.kind === "finish" && g.arrive) && inOut ? ". Finish without more rest" : ""}{w.skipped?.length ? `. ${w.skipped.map((s) => station(s.station_id)).join(", ")} will be closed` : ""}</p>
          </> : w.level === "waiting" ? <>Starts {time(w.from)}</> : REASON[w.level]?.(w, race)}
        </div>
      </div>
      <button onClick={() => setOpen(p.id)} className={`edit-only px-3 py-2 rounded-lg text-xs font-semibold ${alert ? "bg-cyan-500 hover:bg-cyan-400 text-gray-950" : "bg-gray-800 hover:bg-gray-700 text-gray-300"}`}>Check</button>
      {unsent(p.id) && <p data-unsent className="col-span-2 text-xs rounded-lg px-3 py-1.5 bg-amber-500/10 text-amber-400">{unsent(p.id).data.status}, on this device, not sent yet</p>}
      {p.check_status && (
        <p className={`col-span-2 text-xs rounded-lg px-3 py-1.5 ${w.level === "pinned" ? "bg-red-500/15 text-red-400 font-semibold" : "bg-gray-800 text-gray-300"}`}>
          {p.check_status}{p.check_until ? ` until ${time(Date.parse(p.check_until))}${Date.parse(p.check_until) <= t ? " (passed)" : ""}` : ""} · {p.check_by || "?"} at {time(Date.parse(p.check_at))}{p.check_comment ? ` · ${p.check_comment}` : ""}
        </p>
      )}
    </div>
  );

  const section = (title, hint, list, { color = "text-gray-300", alert, empty, gate } = {}) => (list.length > 0 || empty) && (
    <section key={title} data-section={title} className={`bg-gray-900 border rounded-xl overflow-hidden ${alert && list.length ? "border-red-500/40" : "border-gray-800"}`}>
      <div className="px-4 py-3 flex flex-wrap items-baseline gap-x-3"><h2 className={`text-sm font-semibold ${color}`}>{title} ({list.length})</h2><span className="text-xs text-gray-600">{hint}</span></div>
      {list.length ? list.map((r) => showRow(r, alert, gate)) : <p className="px-4 pb-4 text-sm text-gray-500">{empty}</p>}
    </section>
  );

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]"><h1 className="text-2xl font-bold text-white">Timing</h1><p className="text-gray-500 text-sm mt-1">{activeEvent?.name}</p></div>
          {races.length > 1 && <select aria-label="Race" value={raceId} onChange={(e) => setRaceId(e.target.value)} className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
            <option value="">All races</option>{races.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
          <Link to="/TimingReport" className="flex items-center gap-2 px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 font-semibold rounded-lg text-sm"><FileText className="w-4 h-4" /> Timing report</Link>
        </div>
        <Outbox event={activeEvent} />
        {(data?.reports.catchingUp || []).map((x) => <p key={x} data-catching-up className="text-sm text-cyan-300 bg-cyan-500/10 border border-cyan-500/30 rounded-xl px-4 py-3">{x} Positions below may jump.</p>)}
        {stale && <p role="alert" className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">No connection. This list may be out of date.</p>}
        {unwatched.length > 0 && <p data-unwatched className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">Not watched, because they have no race or their race has no course: {unwatched.length} active bib{unwatched.length === 1 ? "" : "s"} ({unwatched.slice(0, 8).map((p) => p.bib_number).join(", ")}{unwatched.length > 8 ? ", …" : ""}).</p>}
        {data && rows.length === 0 && (
          <div className="py-14 text-center text-gray-500 text-sm space-y-2"><Timer className="w-8 h-8 mx-auto opacity-30" /><p>Nobody to watch.</p>
            <p className="text-xs text-gray-600 max-w-md mx-auto">Needs a race with a start time, a course and an expected pace, and bibs in that race that have not dropped or finished.</p></div>
        )}
        {data && rows.length > 0 && <>
          {doubtfulStarts(rows).map(({ race, count }) => <p key={race.id} data-start className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{count} bibs of <b>{race.name}</b> were logged too soon after its start at {time(Date.parse(race.start_time))}. Check the start time on the Races page.</p>)}
          {quiet.map((q) => <p key={q.station_id} className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{q.count} {q.count === 1 ? "bib is" : "bibs are"} overdue at <b>{station(q.station_id)}</b>, and {q.silent === null ? "nothing was ever received from there" : `the last entry from there came in ${duration(q.silent)} ago`}. The station may be offline: ask them on the radio first.</p>)}
          {hushed.map((q) => <p key={q.station_id} data-hushed className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{q.count} {q.count === 1 ? "bib is" : "bibs are"} logged in at <b>{station(q.station_id)}</b> for too long, and {q.silent === null ? "nothing was ever received from there" : `the last entry from there came in ${duration(q.silent)} ago`}. Their OUT may still be on a device there: ask for the list by radio.</p>)}
          {section("Overdue", "Check on these bibs", of("pinned", "overdue"), { color: "text-red-400", alert: true, empty: "Nobody is overdue." })}
          {section("Too long in a station", "Ask the station: still there, or was an OUT missed?", of("long"), { color: "text-red-400", alert: true })}
          {section("Behind", "Not expected to make a closing gate", behind, { color: "text-red-400", alert: true, gate: true })}
          {questioned.length > 0 && (
            <section data-section="Check these entries" className="bg-gray-900 border border-amber-500/40 rounded-xl overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap items-baseline gap-x-3"><h2 className="text-sm font-semibold text-amber-400">Check these entries ({questioned.length})</h2><span className="text-xs text-gray-600">Until then the clock runs from the last entry that fits</span></div>
              {questioned.map(({ p, race }) => (
                <div key={p.id} data-bib={p.bib_number} className="px-4 py-3 border-t border-gray-800/60 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex-1 min-w-[14rem] text-xs text-gray-400">
                    <span className="flex items-center gap-2 mb-1"><span className="font-mono font-bold text-cyan-400 text-sm">{p.bib_number}</span><RaceTag race={race} races={races} /><span className="text-sm text-white truncate">{p.runner_name}</span></span>
                    <b className="text-gray-200">{odd(p)}</b>. {p.missed ? `Not logged at ${listed(p.missed)}, which logged others then. Wrong bib?` : FLAG_TEXT[p.odd_flag]}
                  </div>
                  {p.odd_flag !== "off_course" && <button onClick={() => settle(p, true)} className="edit-only px-3 py-2 rounded-lg text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200">Entry is right</button>}
                  <button onClick={() => settle(p, false)} className="edit-only px-3 py-2 rounded-lg text-xs font-semibold text-red-400 hover:bg-red-500/10">Delete entry</button>
                </div>
              ))}
            </section>
          )}
          {section("Late", "Often just a nap on the trail", of("late"), { color: "text-amber-400" })}
          {section("Checked", "Back on the list when the time runs out", of("checked"))}
          {section("On the way", "Next arrivals first", of("ok", "waiting"))}
          {section("In a station", "Longest first", of("in"))}
          {section("Not projected", "", of("unknown", "end"))}
          {noLimit.length > 0 && <p className="text-xs text-gray-500 text-center">{noLimit.map((r) => r.name).join(" and ")}: set the fastest reasonable paces on the Races page to see who is behind the closing gates.</p>}
          <p className="text-xs text-gray-600 text-center">A reminder to check on people, not proof that somebody is safe or missing. It only knows what has been logged.</p>
        </>}
      </div>
      {selected && <CheckDialog key={open} row={selected} eventId={activeEventId} tz={tz} operators={data.operators} onClose={() => setOpen(null)} onSaved={saved(selected)} />}
    </div>
  );
}
