import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Globe, Radio, Wifi, WifiOff, Zap } from "lucide-react";
import { db } from "@/api/ecs";
import { onResync } from "@/api/live";
import BackupStatus from "@/components/BackupStatus";
import { useEvent } from "@/components/EventContext";
import { useLinks } from "@/components/StationLink";
import { formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { connectivity, isThere } from "@/lib/stationLink";
import { steady } from "@/lib/steady";
import { duration } from "@/lib/watch";

const NET = {
  live: { Icon: Wifi, color: "text-emerald-400", dot: "bg-emerald-400", word: "Live" }, intermittent: { Icon: Zap, color: "text-amber-400", dot: "bg-amber-400", word: "Intermittent" },
  dead: { Icon: WifiOff, color: "text-red-400", dot: "bg-red-500", word: "Dead" }, never: { Icon: WifiOff, color: "text-gray-500", dot: "bg-gray-600", word: "Never connected" },
};
const DAY = 24 * 3600 * 1000;

/** Every station of the event: is it connected, who is signed in there, and when was it last heard, in whatever way. Only to look at. */
export default function StationStatus() {
  const { activeEvent, activeEventId } = useEvent();
  return activeEvent ? <Table key={activeEventId} event={activeEvent} /> : <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;
}

function Table({ event }) {
  const tz = event.timezone || "America/Phoenix", links = useLinks(event.id);
  const [data, setData] = useState(null);
  useEffect(() => {
    let gone = false;
    const load = () => Promise.all([db.aideStations.filter({ event_id: event.id }), db.operators.filter({ event_id: event.id })]).then(([stations, operators]) => { if (!gone) setData({ stations, operators }); }).catch(() => {});
    load();
    const refresh = steady(load), offs = [db.aideStations.subscribe(refresh), db.operators.subscribe(refresh), onResync(load)];
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [event.id]);

  const now = links?.now || Date.now(), at = (ms) => { const iso = new Date(ms).toISOString(); return now - ms < DAY / 2 ? formatEventTime(iso, tz, false) : formatEventDateTime(iso, tz, false); };
  const ago = (ms) => (now - ms < 60000 ? "just now" : `${duration(now - ms)} ago`);
  const rows = (data?.stations || []).map((s) => { const l = links?.stations[s.id]; return { s, l, c: connectivity(l, now) }; });
  const count = (k) => rows.filter((r) => r.c.internet === k).length;
  const name = (call) => data.operators.find((o) => o.callsign.toUpperCase() === call)?.full_name || "";
  const cell = "px-4 py-3 align-top";
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div><h1 className="text-2xl font-bold text-white">Station Connectivity</h1><p className="text-gray-500 text-sm mt-1">{event.name}</p></div>
        {(event.backup || event.copy) && <BackupStatus event={event} />}
        {links && data && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Object.entries(NET).map(([k, n]) => <div key={k} data-count={k} className="bg-gray-900 border border-gray-800 rounded-xl p-3 text-center"><div className={`text-2xl font-bold ${n.color}`}>{count(k)}</div><div className="text-xs text-gray-500 mt-0.5">{n.word}</div></div>)}</div>}
        {!links || !data ? <p className="text-sm text-gray-500">Loading...</p> : !rows.length ? <p className="text-sm text-gray-500">This event has no stations yet. Add them under <Link to="/AideStations" className="underline">Positions / Stations</Link>.</p> : (
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm text-left block md:table">
              <thead className="hidden md:table-header-group text-xs text-gray-500 uppercase tracking-wider"><tr>{["Station", "Internet", "Signed in there", "Last heard"].map((h) => <th key={h} className="font-medium px-4 py-3">{h}</th>)}</tr></thead>
              <tbody className="block md:table-row-group">{rows.map(({ s, l, c }) => {
                const n = NET[c.internet], people = l?.people || [], here = people.filter((p) => isThere(p, now)), left = people.filter((p) => !here.includes(p));
                const person = (p, on) => <li key={p.by} data-person={p.by || "-"} className={on ? "text-white" : "text-gray-500"}><b className="font-mono">{p.by || "No callsign"}</b>{name(p.by) && <span className="ml-1.5 text-gray-400">{name(p.by)}</span>}<span className="block text-xs text-gray-500">{on ? `since ${at(Date.parse(p.first))}` : `until ${at(Date.parse(p.seen))}`}</span></li>;
                return (
                  <tr key={s.id} data-station={s.id} data-internet={c.internet} className="block md:table-row border-t border-gray-800 first:border-t-0 md:first:border-t py-2 md:py-0">
                    <td className={`block md:table-cell ${cell} py-1.5 md:py-3`}><span className="font-medium text-white">{s.name}</span>{s.station_id && <span className="ml-2 text-xs font-mono text-cyan-400">{s.station_id}</span>}</td>
                    <td className={`block md:table-cell ${cell} py-1.5 md:py-3`}><span className={`inline-flex items-center gap-1.5 font-semibold ${n.color}`}><n.Icon className="w-4 h-4" /> {n.word}{c.internet === "dead" && ` for ${duration(now - c.since)}`}</span>
                      {["live", "intermittent"].includes(c.internet) && <span className="block text-xs text-gray-500">{c.internet === "intermittent" ? `lost ${c.drops} times in the last hour` : `since ${at(c.since)}`}</span>}
                      {c.internet === "dead" && <span className="block text-xs text-gray-500">last at {at(c.since)}</span>}</td>
                    <td className={`block md:table-cell ${cell} py-1.5 md:py-3`}>{people.length ? <ul className="space-y-1">{here.map((p) => person(p, true))}{left.slice(0, here.length ? 1 : 2).map((p) => person(p, false))}
                      {left.length > (here.length ? 1 : 2) && <li><details><summary className="cursor-pointer text-xs text-gray-500">Earlier ({left.length - (here.length ? 1 : 2)})</summary><ul className="mt-1 space-y-1">{left.slice(here.length ? 1 : 2).map((p) => person(p, false))}</ul></details></li>}</ul> : <span className="text-gray-600">Nobody yet</span>}</td>
                    <td data-heard={c.how} className={`block md:table-cell ${cell} py-1.5 md:py-3`}>{c.heard ? <><span className="text-white">{ago(c.heard)}</span><span className="flex items-center gap-1 text-xs text-gray-500">{c.how === "radio" ? <><Radio className="w-3 h-3" /> by radio</> : <><Globe className="w-3 h-3" /> over the internet</>}, {at(c.heard)}</span></> : <span className="text-gray-600">Never</span>}</td>
                  </tr>);
              })}</tbody>
            </table>
          </div>)}
        <p className="text-xs text-gray-500">A station counts as connected while a device with that station in its sidebar, or on Mobile Entry, has ECS open. A phone with its screen off, or somebody who works offline by choice, shows as dead. Radio is what net control wrote down for a station: a form, a message or a log entry.</p>
      </div>
    </div>
  );
}
