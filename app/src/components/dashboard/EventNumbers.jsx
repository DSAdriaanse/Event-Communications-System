import { useEffect, useState } from "react";
import { Activity, Flag, Footprints, Gauge, HeartHandshake, MapPin, MessageSquare, PackageCheck, Trophy, Users } from "lucide-react";
import { db, eventStats } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { formatPace } from "@/lib/pace";
import { steady } from "@/lib/steady";

const n = (x) => Number(x || 0).toLocaleString("en-US");
const some = (...parts) => parts.filter(Boolean).join(", ");

/** What everybody did together so far, under the cards of the Dashboard. */
export default function EventNumbers({ eventId, tz }) {
  const [s, setS] = useState(null), offline = useOffline();
  useEffect(() => {
    let gone = false;
    setS(null);
    const load = () => eventStats(eventId).then((x) => { if (!gone) setS(x); });
    load().catch(() => {});
    const refresh = steady(load, 3000, 20000), offs = [db.participants, db.eventLogs, db.resourceRequests, db.aideStations].map((c) => c.subscribe(refresh)), each = setInterval(refresh, 60000);
    return () => { gone = true; refresh.stop(); clearInterval(each); offs.forEach((f) => f()); };
  }, [eventId]);
  if (!s) return offline ? <p className="text-sm text-gray-500">The numbers of the event need a connection.</p> : null;
  const { participants: p, entries: e, messages: m, requests: r, stations: t } = s;
  const cards = [
    p.all > 0 && ["Participants tracked", n(p.all), some(p.course > 0 && `${n(p.course)} on the course`, p.finished > 0 && `${n(p.finished)} finished`, p.stopped > 0 && `${n(p.stopped)} stopped`) || "nobody seen yet", Users],
    ["Times logged", n(e.all), some(`${n(e.hour)} in the last hour`, e.radio > 0 && `${n(e.radio)} by radio`), Activity],
    s.miles > 0 && ["Miles covered together", n(s.miles), "by all participants, to where they were last seen", Footprints],
    s.pace > 0 && ["Typical pace", formatPace(s.pace), "half of them are faster, half slower", Gauge],
    ["Radio messages", n(m.all), `${n(m.hour)} in the last hour`, MessageSquare],
    ["Requests fulfilled", r.all ? `${n(r.done)} of ${n(r.all)}` : "0", r.open ? `${n(r.open)} still open` : r.all ? "none open" : "nobody asked for anything yet", PackageCheck],
    t.all > 0 && ["Stations reporting", `${n(t.reporting)} of ${n(t.all)}`, `a time logged in the last ${t.hours} hours`, MapPin],
    e.people > 0 && ["People logging", n(e.people), "callsigns and names with an entry", HeartHandshake],
    t.busiest && ["Busiest station", t.busiest.name, `${n(t.busiest.n)} times logged`, Flag],
  ].filter(Boolean);
  const day = (x) => formatEventDateTime(x, tz, false), time = (x) => (Date.now() - Date.parse(x) < 12 * 3600000 ? formatEventTime(x, tz, false) : day(x)), iso = (x) => String(x || "").replace(" ", "T");
  return (
    <section data-numbers aria-label="The event so far" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-semibold text-white">The event so far</h2><span className="text-xs text-gray-500">{offline ? "No connection. As of" : "As of"} {formatEventTime(s.at, tz, false)}</span></div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {cards.map(([label, value, sub, Icon]) => (
          <div key={label} data-number={label} className="rounded-xl border border-gray-800 bg-gray-900 p-4 min-w-0">
            <p className="flex items-center gap-1.5 text-xs text-gray-400"><Icon className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" /> {label}</p>
            <p className={`mt-1 font-bold text-white break-words ${String(value).length > 11 ? "text-base" : "text-2xl"}`}>{value}</p>
            <p className="text-xs text-gray-500 mt-0.5">{sub}</p>
          </div>))}
      </div>
      {s.front.length > 0 && (
        <div data-front className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <p className="flex items-center gap-1.5 text-xs text-amber-400 mb-2"><Trophy className="w-3.5 h-3.5" /> Out front</p>
          <ul className="space-y-1 text-sm text-gray-300">{s.front.map((f) => <li key={f.race}>{s.front.length > 1 && <span className="text-gray-500">{f.race}: </span>}<b className="text-white">Bib {f.bib}</b> {f.finished ? "was the first to finish" : `is at mile ${f.mile}${f.place ? `, ${f.place}` : ""}`}{f.at ? `, ${time(iso(f.at))}` : ""}</li>)}</ul>
          <p className="text-xs text-gray-500 mt-2">From what stations logged. Not an official result.</p>
        </div>)}
    </section>);
}
