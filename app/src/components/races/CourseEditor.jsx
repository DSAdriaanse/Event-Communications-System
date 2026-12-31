import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Repeat, Route, Save, Trash2 } from "lucide-react";
import { saveCourse } from "@/api/ecs";
import DraftCourse from "@/components/races/DraftCourse";
import { courseProblems, repeatSection, visitNumbers } from "@/lib/course";
import { formatEventDateTime, fromEventLocalInput, toEventLocalInput } from "@/lib/eventTime";

const input = "bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const small = "px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700 disabled:opacity-40 flex items-center gap-1.5";

/** A race's stops in order. Edits stay on this page until Save course, which replaces the whole course at once. */
export default function CourseEditor({ race, stops: saved, stations, tz, canEdit, onSaved }) {
  const fromSaved = () => saved.map((s) => ({ id: s.id, station_id: s.station_id, mile: s.mile, cutoff: toEventLocalInput(s.cutoff, tz) }));
  const [stops, setStops] = useState(fromSaved);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [drafting, setDrafting] = useState(false);
  const [rep, setRep] = useState(null);      // { from, to, times } while the repeat form is open

  // follow changes made elsewhere, but never over somebody's unsaved edits
  const key = JSON.stringify(saved);
  useEffect(() => { if (!dirty) setStops(fromSaved()); }, [key, tz]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const visits = useMemo(() => visitNumbers(stops), [stops]);
  const problems = useMemo(() => courseProblems(stops), [stops]);
  const nameOf = useMemo(() => Object.fromEntries(stations.map((s) => [s.id, s.station_id ? `${s.station_id} – ${s.name}` : s.name])), [stations]);

  const change = (next) => { setStops(next); setDirty(true); setMsg(null); };
  const set = (i, patch) => change(stops.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const move = (i, d) => {
    const next = [...stops];
    // the miles belong to the places in the list, so only the station and its cutoff move
    const a = next[i], b = next[i + d];
    next[i] = { ...b, mile: a.mile };
    next[i + d] = { ...a, mile: b.mile };
    change(next);
  };

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const out = await saveCourse(race.id, stops.map((s) => ({ id: s.id, station_id: s.station_id, mile: Number(s.mile), cutoff: fromEventLocalInput(s.cutoff, tz) })));
      setStops(out.map((s) => ({ ...s, cutoff: toEventLocalInput(s.cutoff, tz) })));
      setDirty(false);
      setMsg({ ok: true, text: `Course saved: ${out.length} stop${out.length === 1 ? "" : "s"}.` });
      onSaved?.();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  };

  const applyRepeat = () => {
    change(repeatSection(stops.map((s) => ({ ...s, mile: Number(s.mile) })), rep.from, rep.to, rep.times));
    setRep(null);
  };
  const optionText = (i) => `${i + 1}. ${nameOf[stops[i].station_id] || "?"} (mile ${stops[i].mile})`;

  if (!stops.length && !canEdit) return <p className="text-sm text-gray-600">No course yet.</p>;

  return (
    <div data-course={race.id} className="space-y-2">
      {stops.length > 0 && (
        <div className="overflow-x-auto">
          {/* a table on wide screens; on a phone each stop is a small card */}
          <table className="block md:table w-full text-sm">
            <thead className="hidden md:table-header-group"><tr className="text-left text-xs text-gray-500">
              <th className="py-1 pr-2 w-8">#</th><th className="py-1 pr-2">Station</th><th className="py-1 pr-2 w-24">Mile</th><th className="py-1 pr-2 w-20">Leg</th><th className="py-1 pr-2 w-52">Cutoff</th>{canEdit && <th className="w-24" />}
            </tr></thead>
            <tbody className="block md:table-row-group">
              {stops.map((s, i) => {
                const leg = i ? Number(s.mile) - Number(stops[i - 1].mile) : null;
                return (
                  <tr key={s.id || `new${i}`} data-stop={i} className="flex flex-wrap items-start gap-x-2 md:table-row py-1.5 md:py-0 align-top border-t border-gray-800/60">
                    <td className="order-1 w-5 md:w-auto py-1.5 md:pr-2 text-gray-500 font-mono text-xs pt-3">{i + 1}</td>
                    <td className="order-2 flex-1 basis-[calc(100%-9rem)] min-w-0 py-1.5 md:pr-2">
                      <div className="flex flex-wrap md:flex-nowrap items-center gap-x-2 gap-y-1">
                        {canEdit ? (
                          <select value={s.station_id} onChange={(e) => set(i, { station_id: e.target.value })} aria-label={`Station of stop ${i + 1}`} className={`${input} w-full md:min-w-[150px]`}>
                            <option value="">— Station —</option>
                            {stations.map((st) => <option key={st.id} value={st.id}>{nameOf[st.id]}</option>)}
                          </select>
                        ) : <span className="text-gray-200 py-1">{nameOf[s.station_id]}</span>}
                        {visits[i].visits > 1 && s.station_id && <span className="text-[11px] text-violet-300 whitespace-nowrap">visit {visits[i].visit} of {visits[i].visits}</span>}
                      </div>
                      {canEdit && problems[i] && <p className="text-xs text-amber-400 mt-1">{problems[i]}</p>}
                    </td>
                    <td className="order-4 ml-7 md:ml-0 py-1 md:py-1.5 md:pr-2"><span className="md:hidden text-xs text-gray-500 mr-2">Mile</span>{canEdit
                      ? <input type="number" min="0" step="0.1" value={s.mile} onChange={(e) => set(i, { mile: e.target.value })} aria-label={`Mile of stop ${i + 1}`} className={`${input} w-20`} />
                      : <span className="text-gray-300 font-mono">{s.mile}</span>}</td>
                    <td className="order-4 py-1 md:py-1.5 md:pr-2 text-xs text-gray-500 pt-3 md:pt-3 whitespace-nowrap">{leg !== null && leg >= 0 ? `${leg.toFixed(1)} mi` : ""}</td>
                    <td className={`order-5 ml-7 md:ml-0 max-w-[calc(100%-1.75rem)] md:max-w-none py-1 md:py-1.5 md:pr-2 ${canEdit || s.cutoff ? "" : "hidden md:table-cell"}`}><span className="md:hidden text-xs text-gray-500 mr-2">Cutoff</span>{canEdit
                      ? <input type="datetime-local" value={s.cutoff} onChange={(e) => set(i, { cutoff: e.target.value })} aria-label={`Cutoff of stop ${i + 1}`} className={input} />
                      : <span className="text-gray-400 text-xs">{s.cutoff ? formatEventDateTime(fromEventLocalInput(s.cutoff, tz), tz) : "—"}</span>}</td>
                    {canEdit && <td className="order-3 md:order-none py-1.5 pt-2.5">
                      <div className="flex gap-3 md:gap-1.5 text-gray-500">
                        <button title="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="hover:text-white disabled:opacity-25"><ArrowUp className="w-4 h-4" /></button>
                        <button title="Move down" disabled={i === stops.length - 1} onClick={() => move(i, 1)} className="hover:text-white disabled:opacity-25"><ArrowDown className="w-4 h-4" /></button>
                        <button title="Remove stop" onClick={() => change(stops.filter((_, n) => n !== i))} className="hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {drafting && (
        <DraftCourse eventId={race.event_id} stations={stations} hasStops={stops.length > 0} onClose={() => setDrafting(false)}
          onDraft={(next, added) => {
            change(next); setDrafting(false); setRep(null);
            setMsg({ ok: true, text: `Drafted ${next.length} stops${added ? ` and added ${added} position${added === 1 ? "" : "s"}` : ""}. Check them, then save the course.` });
            if (added) onSaved?.();
          }} />
      )}
      {canEdit && (
        <>
          {rep && (
            <div data-repeat className="bg-gray-950 border border-gray-800 rounded-lg p-3 flex flex-wrap items-center gap-2 text-sm text-gray-300">
              <span>Run from</span>
              <select aria-label="First stop of the lap" value={rep.from} onChange={(e) => setRep({ ...rep, from: +e.target.value, to: Math.max(rep.to, +e.target.value) })} className={`${input} max-w-full`}>
                {stops.map((_, i) => i > 0 && <option key={i} value={i}>{optionText(i)}</option>)}
              </select>
              <span>to</span>
              <select aria-label="Last stop of the lap" value={rep.to} onChange={(e) => setRep({ ...rep, to: +e.target.value })} className={`${input} max-w-full`}>
                {stops.map((_, i) => i >= rep.from && <option key={i} value={i}>{optionText(i)}</option>)}
              </select>
              <input aria-label="Times" type="number" min="2" max="50" value={rep.times} onChange={(e) => setRep({ ...rep, times: +e.target.value })} className={`${input} w-16`} />
              <span>times in all.</span>
              <span className="text-xs text-gray-500">One lap is {(Number(stops[rep.to].mile) - Number(stops[rep.from - 1].mile)).toFixed(1)} miles, counted from {nameOf[stops[rep.from - 1].station_id] || "the stop before"}.</span>
              <button onClick={applyRepeat} disabled={!(rep.times >= 2 && rep.times <= 50) || (rep.to - rep.from + 1) * (rep.times - 1) + stops.length > 500} className={small}>Add laps</button>
              <button onClick={() => setRep(null)} className="text-xs text-gray-500 hover:text-white">Cancel</button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button onClick={() => change([...stops, { station_id: "", mile: stops.length ? "" : 0, cutoff: "" }])} className={small}><Plus className="w-3.5 h-3.5" /> Add stop</button>
            <button onClick={() => setDrafting(true)} className={small}><Route className="w-3.5 h-3.5" /> Draft from a track</button>
            {!rep && stops.length > 1 && !Object.keys(problems).length && <button onClick={() => setRep({ from: 1, to: stops.length - 1, times: 2 })} className={small}><Repeat className="w-3.5 h-3.5" /> Repeat a section</button>}
            <button onClick={save} disabled={!dirty || busy || Object.keys(problems).length > 0}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950 disabled:opacity-40 flex items-center gap-1.5"><Save className="w-3.5 h-3.5" /> Save course</button>
            {dirty && !busy && <><span className="text-xs text-amber-400">Not saved yet</span><button onClick={() => { setStops(fromSaved()); setDirty(false); setRep(null); setMsg(null); }} className="text-xs text-gray-500 hover:text-white underline">Undo changes</button></>}
            {msg && <span data-course-msg className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</span>}
          </div>
        </>
      )}
    </div>
  );
}
