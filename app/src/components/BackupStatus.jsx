import { useEffect, useState } from "react";
import { Server } from "lucide-react";
import { backupServers } from "@/api/ecs";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";

const LOOK = { good: ["text-emerald-400", "bg-emerald-400"], warn: ["text-amber-400", "bg-amber-400"], bad: ["text-red-400", "bg-red-500"], none: ["text-gray-500", "bg-gray-600"] };

/** On Station Connectivity, for an event with a backup server: whether the servers are there, and how old their copies are. */
export default function BackupStatus({ event }) {
  const [st, setSt] = useState(null), tz = event.timezone;
  useEffect(() => {
    let gone = false;
    const load = () => backupServers(event.id).then((s) => { if (!gone) setSt(s); }, () => {});
    load();
    const t = setInterval(load, 30000);
    return () => { gone = true; clearInterval(t); };
  }, [event.id, event.copy?.state]);
  if (!st || (!st.main && !st.servers.length)) return null;
  const at = (iso) => (formatEventDate(iso, tz) === formatEventDate(st.now, tz) ? formatEventTime : formatEventDateTime)(iso, tz, false);
  const rows = [];
  if (st.main) {
    const m = st.main, s = st.self, local = ["local", "sending"].includes(s.state);
    rows.push({ name: "Main server", tag: m.name, look: !m.on ? "none" : m.answers ? "good" : "bad", word: !m.on ? "Copying is turned off" : m.answers ? "Live" : `Dead${m.fails ? ` for ${m.fails} min` : ""}`, more: m.answers ? "" : m.ok && `last at ${at(m.ok)}` });
    rows.push({ name: "This backup server", look: local || s.state === "ok" || s.state === "follow" ? "good" : "warn", word: local ? "Net control works here" : s.state === "follow" ? "Follows the other backup server" : "Keeps a copy", more: local ? `since ${at(s.since)}, with a copy of ${at(s.copy)}` : s.copy && `copy of ${at(s.copy)}`, why: s.why });
  }
  st.servers.forEach((x) => rows.push({ name: x.name, tag: x.primary ? "For net control" : st.main ? "Follows this server" : "Spare", look: x.never ? "none" : x.quiet ? "bad" : x.state === "local" || ["ok", "follow"].includes(x.state) ? "good" : "warn",
    word: x.never ? "Never connected" : x.quiet ? "Dead" : x.state === "local" ? "Net control works there" : "Live",
    more: x.never ? "" : [x.quiet && `last heard ${at(x.at)}`, x.state === "local" && `since ${at(x.since)}`, x.copy ? `copy of ${at(x.copy)}` : "no copy of this event"].filter(Boolean).join(", "), why: [!["ok", "local", "follow", ""].includes(x.state) && x.why, x.shared && "Another server uses the same key."].filter(Boolean).join(" ") }));
  return <section data-backup-status className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
    <h2 className="flex items-center gap-2 px-4 py-3 text-sm font-semibold text-white"><Server className="w-4 h-4 text-gray-500" /> {st.main ? "Servers" : "Backup servers"}</h2>
    {rows.map((r) => <div key={r.name} data-server={r.name} data-look={r.look} className="flex flex-col sm:flex-row sm:items-baseline gap-x-4 gap-y-1 px-4 py-3 border-t border-gray-800 text-sm">
      <p className="sm:w-64 flex-shrink-0 font-medium text-white break-words">{r.name}{r.tag && <span className="block text-xs font-normal text-gray-500 break-all">{r.tag}</span>}</p>
      <p className="min-w-0"><span className={`inline-flex items-center gap-1.5 font-semibold ${LOOK[r.look][0]}`}><span className={`w-2 h-2 rounded-full ${LOOK[r.look][1]}`} /> {r.word}</span>{r.more && <span className="block text-xs text-gray-500">{r.more}</span>}{r.why && <span className="block text-xs text-amber-400">{r.why}</span>}</p>
    </div>)}
  </section>;
}
