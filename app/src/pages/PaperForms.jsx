import { mailedBy } from "@/lib/notifyRoles";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Printer, Send } from "lucide-react";
import { callFunction, db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { FORMS, paperForms } from "@/lib/paperForms";
import { ICS } from "@/lib/icsForms";
import { useAccess } from "@/lib/mode";
import { openPrint } from "@/lib/safeHtml";
import { tracksInOut } from "@/lib/sightings";

const MAX = 300;
// what the ICS forms are filled in from
const RECORDS = { aide_stations: "aideStations", assignments: "assignments", operators: "operators", frequencies: "frequencies", resource_requests: "resourceRequests", participants: "participants", event_logs: "eventLogs", bulletins: "bulletins" };

/** Blank forms to print before the event, with the event and the station filled in, and the ICS forms, filled in from ECS. */
export default function PaperForms() {
  const { activeEvent, activeEventId, races } = useEvent();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const wanted = new URLSearchParams(useLocation().search).get("ics");
  const [forms, setForms] = useState(wanted ? [] : ["relay"]);
  const [ics, setIcs] = useState(ICS.filter((f) => f.id === wanted).map((f) => f.id));
  const [records, setRecords] = useState(null), [sending, setSending] = useState("");
  const { canEdit } = useAccess();
  const [picked, setPicked] = useState([]);          // station ids, "" = a form without a station
  const [copies, setCopies] = useState(1);

  useEffect(() => {
    setData(null); setError("");
    if (!activeEventId) return;
    let gone = false;
    const E = { event_id: activeEventId };
    Promise.all([db.aideStations.filter(E, "sort_order"), db.frequencies.filter(E, "sort_order"), db.raceStops.filter(E, "position")]).then(([stations, frequencies, stops]) => {
      if (gone) return;
      const open = stations.filter((s) => s.status !== "Closed").map((s) => s.id);
      setData({ stations, frequencies, stops }); setPicked(open.length ? open : [""]);
    }).catch(() => { if (!gone) setError("Could not load the stations. Check the connection and open this page again."); });
    return () => { gone = true; };
  }, [activeEventId]);

  // loaded when the first of them is chosen, and again when the page is opened
  const filled = ics.length > 0;
  useEffect(() => {
    setRecords(null);
    if (!activeEventId || !filled) return;
    let gone = false;
    Promise.all(Object.values(RECORDS).map((name) => db[name].filter({ event_id: activeEventId }))).then((all) => { if (!gone) setRecords(Object.fromEntries(Object.keys(RECORDS).map((k, i) => [k, all[i]]))); })
      .catch(() => { if (!gone) setError("Could not load what the ICS forms are filled in from. Check the connection and open this page again."); });
    return () => { gone = true; };
  }, [activeEventId, filled]);

  if (!activeEvent) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;

  const toggle = (list, set, id) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const chosen = data ? [...data.stations.filter((s) => picked.includes(s.id)), ...(picked.includes("") ? [null] : [])] : [];
  const pages = chosen.length * forms.length * copies;
  const make = (stations, n, ids) => paperForms({ event: activeEvent, stations, forms, copies: n, inOut: tracksInOut(activeEvent), frequencies: data.frequencies, races, stops: data.stops, ics: ids, data: records });
  const ready = !filled || !!records, what = [pages > 0 && `${pages} ${pages === 1 ? "page" : "pages"}`, filled && `${ics.length} ICS ${ics.length === 1 ? "form" : "forms"}`].filter(Boolean).join(" and ");
  const mail = async (f) => {
    const rule = activeEvent.notify?.lists?.reports, everyone = rule?.all !== false;
    const [ops, shifts] = await Promise.all([db.operators, db.assignments].map((c) => c.filter({ event_id: activeEventId }).catch(() => [])));
    const n = new Set(ops.filter((o) => o.email && (everyone || mailedBy(rule, o, shifts))).map((o) => o.email.trim().toLowerCase())).size;
    if (!n) { alert(everyone ? "No operator of this event has an e-mail address." : "Nobody on this event's list for reports has an e-mail address (Events, Edit)."); return; }
    if (!confirm(`E-mail ${f.name} to ${n} ${n === 1 ? "operator" : "operators"} of this event now?`)) return;
    setSending(f.id);
    try {
      const { sent, errors = [] } = (await callFunction("sendICSEmail", { event_id: activeEventId, form_type: f.id })).data;
      alert(`${f.name} was sent to ${sent} of ${n}.${errors.length ? "\nThe others failed. Check the mail settings of the server." : ""}`);
    } catch (e) { alert(`Not sent. ${e?.message || ""}`); }
    setSending("");
  };
  const box = "accent-cyan-500 mt-0.5 flex-shrink-0";
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[13rem]"><h1 className="text-2xl font-bold text-white">Paper Forms</h1><p className="text-gray-500 text-sm mt-1">For {activeEvent.name}: blank forms with the station filled in, and ICS forms filled in from ECS</p></div>
          <label className="flex items-center gap-2 text-sm text-gray-400">Copies <input type="number" min={1} max={20} value={copies} onChange={(e) => setCopies(Math.min(20, Math.max(1, Math.round(Number(e.target.value)) || 1)))} className="w-20 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none" /></label>
          <button onClick={() => openPrint(make(chosen, copies, ics))} disabled={!what || !ready || pages > MAX} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm whitespace-nowrap"><Printer className="w-4 h-4" /> Print {what || "0 pages"}</button>
        </div>
        {error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>}
        {pages > MAX && <p className="text-sm text-amber-400">At most {MAX} pages at a time.</p>}
        {data && (
          <div className="grid lg:grid-cols-[20rem_minmax(0,1fr)] gap-5 items-start">
            <div className="space-y-5">
              <fieldset className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3"><legend className="sr-only">Blank forms</legend><p className="text-sm font-semibold text-white">Blank forms, for each station</p>
                {FORMS.map((f) => <label key={f.id} className="flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={forms.includes(f.id)} onChange={() => toggle(forms, setForms, f.id)} className={box} /><span>{f.name}<span className="block text-xs text-gray-500">{f.about}</span></span></label>)}
              </fieldset>
              <fieldset data-ics className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3"><legend className="sr-only">ICS forms</legend><p className="text-sm font-semibold text-white">ICS forms, filled in from ECS</p>
                {ICS.map((f) => <div key={f.id} className="flex items-start gap-2"><label className="flex-1 min-w-0 flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={ics.includes(f.id)} onChange={() => toggle(ics, setIcs, f.id)} className={box} /><span>{f.name}<span className="block text-xs text-gray-500">{f.about}</span></span></label>
                  {f.mail && canEdit && <button type="button" onClick={() => mail(f)} disabled={!!sending} title={`E-mail ${f.name} to all operators`} className="p-1.5 rounded-lg text-gray-500 hover:text-cyan-400 disabled:opacity-40"><Send className="w-4 h-4" /></button>}</div>)}
              </fieldset>
              {forms.length > 0 && <fieldset className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2"><legend className="sr-only">Stations</legend>
                <div className="flex items-center justify-between"><p className="text-sm font-semibold text-white">Stations</p><span className="flex gap-3 text-xs text-cyan-400"><button type="button" onClick={() => setPicked(data.stations.map((s) => s.id))}>All</button><button type="button" onClick={() => setPicked([])}>None</button></span></div>
                {data.stations.map((s) => <label key={s.id} className="flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(picked, setPicked, s.id)} className={box} /><span>{s.name}{s.status === "Closed" && <span className="text-xs text-gray-500"> (closed)</span>}</span></label>)}
                <label className="flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={picked.includes("")} onChange={() => toggle(picked, setPicked, "")} className={box} />Without a station</label>
              </fieldset>}
            </div>
            {what && ready ? <iframe title="Preview" sandbox="" srcDoc={make(chosen.slice(0, 1), 1, ics)} className="w-full h-[75vh] bg-white rounded-xl border border-gray-800" /> : <p className="py-16 text-center text-sm text-gray-500">{what ? "Loading..." : "Choose a form."}</p>}
          </div>)}
      </div>
    </div>
  );
}
