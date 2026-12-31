import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { FORMS, paperForms } from "@/lib/paperForms";
import { openPrint } from "@/lib/safeHtml";
import { tracksInOut } from "@/lib/sightings";

const MAX = 300;

/** Blank forms to print before the event, with the event and the station filled in. */
export default function PaperForms() {
  const { activeEvent, activeEventId, races } = useEvent();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [forms, setForms] = useState(["relay"]);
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

  if (!activeEvent) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;

  const toggle = (list, set, id) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const chosen = data ? [...data.stations.filter((s) => picked.includes(s.id)), ...(picked.includes("") ? [null] : [])] : [];
  const pages = chosen.length * forms.length * copies;
  const make = (stations, n) => paperForms({ event: activeEvent, stations, forms, copies: n, inOut: tracksInOut(activeEvent), frequencies: data.frequencies, races, stops: data.stops });
  const box = "accent-cyan-500 mt-0.5 flex-shrink-0";
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[13rem]"><h1 className="text-2xl font-bold text-white">Paper Forms</h1><p className="text-gray-500 text-sm mt-1">Blank forms for {activeEvent.name}, with the event and the station filled in</p></div>
          <label className="flex items-center gap-2 text-sm text-gray-400">Copies <input type="number" min={1} max={20} value={copies} onChange={(e) => setCopies(Math.min(20, Math.max(1, Math.round(Number(e.target.value)) || 1)))} className="w-20 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none" /></label>
          <button onClick={() => openPrint(make(chosen, copies))} disabled={!pages || pages > MAX} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm whitespace-nowrap"><Printer className="w-4 h-4" /> Print {pages} {pages === 1 ? "page" : "pages"}</button>
        </div>
        {error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>}
        {pages > MAX && <p className="text-sm text-amber-400">At most {MAX} pages at a time.</p>}
        {data && (
          <div className="grid lg:grid-cols-[20rem_minmax(0,1fr)] gap-5 items-start">
            <div className="space-y-5">
              <fieldset className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3"><legend className="sr-only">Forms</legend><p className="text-sm font-semibold text-white">Forms</p>
                {FORMS.map((f) => <label key={f.id} className="flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={forms.includes(f.id)} onChange={() => toggle(forms, setForms, f.id)} className={box} /><span>{f.name}<span className="block text-xs text-gray-500">{f.about}</span></span></label>)}
              </fieldset>
              <fieldset className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2"><legend className="sr-only">Stations</legend>
                <div className="flex items-center justify-between"><p className="text-sm font-semibold text-white">Stations</p><span className="flex gap-3 text-xs text-cyan-400"><button type="button" onClick={() => setPicked(data.stations.map((s) => s.id))}>All</button><button type="button" onClick={() => setPicked([])}>None</button></span></div>
                {data.stations.map((s) => <label key={s.id} className="flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(picked, setPicked, s.id)} className={box} /><span>{s.name}{s.status === "Closed" && <span className="text-xs text-gray-500"> (closed)</span>}</span></label>)}
                <label className="flex items-start gap-2.5 text-sm text-gray-200"><input type="checkbox" checked={picked.includes("")} onChange={() => toggle(picked, setPicked, "")} className={box} />Without a station</label>
              </fieldset>
            </div>
            {pages > 0 ? <iframe title="Preview" sandbox="" srcDoc={make(chosen.slice(0, 1), 1)} className="w-full h-[75vh] bg-white rounded-xl border border-gray-800" /> : <p className="py-16 text-center text-sm text-gray-500">Choose a form and a station.</p>}
          </div>)}
      </div>
    </div>
  );
}
