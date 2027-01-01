import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { LoadText } from "@/components/CarryText";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { takeUpdate } from "@/lib/fromNet";
import { stationCode } from "@/lib/relay";
import { bulletinsOf } from "@/lib/netRows";
import { bibName } from "@/lib/update";

const Part = ({ title, hint, children }) => <div data-part={title} className="border-t border-gray-800 pt-3 space-y-1.5"><h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">{title}{hint && <span className="ml-2 normal-case font-normal tracking-normal">{hint}</span>}</h3>{children}</div>;
const Lines = ({ list }) => <ul className="text-sm text-gray-300 space-y-1">{list.map((x) => <li key={x}>{x.split(" | ").map((p, i) => <span key={i} className={i ? "before:content-['·'] before:mx-1.5 before:text-gray-600" : "text-white font-medium"}>{p}</span>)}</li>)}</ul>;
const SAY = { IN: "in", OUT: "out", SEEN: "seen", DNF: "DNF", DNS: "DNS", FINISH: "finished", WITHDRAWN: "withdrawn" };

/** On the Data Exchange page: load an update from net control, and what this station knows from it. logged: bibs entered here since. */
export default function FromNetControl({ event, station, stations, update, logged, onChange }) {
  const tz = event.timezone || "America/Phoenix";
  const [said, setSaid] = useState(null);
  const load = (text) => {
    let r;
    try { r = takeUpdate(text, { event, station, stations, now: Date.now() }); } catch { r = { error: "This device has no room to store the update." }; }
    setSaid(r); onChange();
    return !r.error;
  };
  const s = update?.state, p = update?.pending, day = (ms) => formatEventDate(new Date(ms).toISOString(), tz), time = (ms) => (day(ms) !== day(Date.now()) ? formatEventDateTime(new Date(ms).toISOString(), tz, false) : formatEventTime(new Date(ms).toISOString(), tz, false));
  const all = s ? Object.entries(s.due).map(([b, x]) => [b, Math.abs(x), x < 0]).sort(([a, x], [b, y]) => (x || Infinity) - (y || Infinity) || a.localeCompare(b, undefined, { numeric: true })) : [], due = all.filter((x) => !x[2]), maybe = all.filter((x) => x[2]);
  const bulletins = bulletinsOf(s, { tz, now: Date.now() });
  const nameOf = (code) => { const l = stations.filter((x) => stationCode(x.station_id, x.name) === code); return l.length === 1 ? l[0].name : code; };
  const Bibs = ({ list }) => <ul className="flex flex-wrap gap-2">{list.map(([b, text]) => <li key={b} data-bib={bibName(b)} title={logged.has(bibName(b).toUpperCase()) ? "Logged here" : undefined} className={`rounded-md border border-gray-800 bg-gray-950 px-2 py-1 text-sm ${logged.has(bibName(b).toUpperCase()) ? "opacity-40 line-through" : ""}`}><b className="font-mono text-white">{bibName(b)}</b>{text && <span className="ml-1.5 text-gray-400">{text}</span>}</li>)}</ul>;
  return (
    <section data-from-net className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-semibold text-white">From net control</h2>{s && <p data-have={update.have} className="text-xs text-gray-400">Update <b className="font-mono text-cyan-400">{update.have}</b>, as of {time(update.at)}{update.by ? `, by ${update.by}` : ""}</p>}</div>
      <LoadText label="Update from net control" placeholder="ECSU1 02-U5 ..." onLoad={load} onError={(error) => setSaid({ error })} hint="Paste an update that you received over the radio, or drop the file here. Resource Requests, Bib Entry and the Communications Log show it too while you are offline. It is only to look at, and is never sent back." />
      {said?.error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{said.error}</p>}
      {said && !said.error && !said.missing.length && <p role="status" data-taken className="text-sm text-emerald-400">{said.again ? `You have update ${said.number} already.` : `Update ${said.number} is complete.`}{said.confirmed.length ? ` Net control has ${said.confirmed.join(", ")}.` : ""}</p>}
      {p && <p data-pending className="flex items-start gap-2 text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>{p.missing.length === 1 ? "Line" : "Lines"} {p.missing.join(", ")} of {p.ref} did not arrive or {p.missing.length === 1 ? "is" : "are"} damaged. Ask: &quot;{p.ref}, {p.missing.length === 1 ? "line" : "lines"} {p.missing.join(", ")} again&quot;, and load the answer here.{s ? " Until then you see the update before." : ""}</span></p>}
      {s && <>
        {bulletins.length > 0 && <Part title="Bulletins" hint="print them on Paper Forms, ICS 213">{[...bulletins].reverse().map((b) => <div key={b.line} data-bulletin className="text-sm text-gray-300"><p><b className="text-white">{b.subject}</b><span className={`ml-2 text-xs ${b.priority === "Routine" ? "text-gray-500" : "text-amber-400"}`}>{[b.number && `No. ${b.number}`, b.priority, b.ms && time(b.ms), b.from && `from ${b.from}`, b.to && `to ${b.to}`].filter(Boolean).join(", ")}</span></p><p>{b.text}</p></div>)}</Part>}
        {s.MSG.length > 0 && <Part title="Messages"><Lines list={[...s.MSG].reverse()} /></Part>}
        {due.length > 0 && <Part title="Due here" hint="crossed out: you logged them"><Bibs list={due.map(([b, ms]) => [b, ms ? time(ms) : "no time yet"])} /></Part>}
        {maybe.length > 0 && <Part title="Maybe on the way" hint="not reported at the station before, may have been missed there"><Bibs list={maybe.map(([b, ms]) => [b, time(ms)])} /></Part>}
        {s.REQ.length > 0 && <Part title="Your requests"><Lines list={s.REQ} /></Part>}
        {s.CUT.length > 0 && <Part title="Closing times"><Lines list={s.CUT} /></Part>}
        {s.ASG.length > 0 && <Part title="Assigned here"><Lines list={s.ASG} /></Part>}
        {s.FRQ.length > 0 && <Part title="Frequencies"><Lines list={s.FRQ} /></Part>}
        {s.pos && Object.keys(s.pos).length > 0 && <details className="border-t border-gray-800 pt-3"><summary className="cursor-pointer text-sm text-cyan-400">Last known position of {Object.keys(s.pos).length} participants</summary><div className="mt-2"><Bibs list={Object.entries(s.pos).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([b, v]) => { const [code, word, ms] = v.split(" "); return [b, `${code === "-" ? "" : `${nameOf(code)} `}${SAY[word] || word} ${time(Number(ms))}`]; })} /></div></details>}
      </>}
    </section>
  );
}
