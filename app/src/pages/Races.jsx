import { steady } from "@/lib/steady";
import { useEffect, useState } from "react";
import { Edit2, Flag, Plus, Trash2 } from "lucide-react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { DEFAULTS } from "@/lib/watch";
import { formatPace, parsePace } from "@/lib/pace";
import { useAccess } from "@/lib/mode";
import RaceTag, { RACE_COLORS } from "@/components/RaceTag";
import CourseEditor from "@/components/races/CourseEditor";
import { formatEventDateTime, fromEventLocalInput, getTzAbbr, toEventLocalInput } from "@/lib/eventTime";

const field = "w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";

const MARGINS = [
  { key: "late_min", label: "Late after (min)", placeholder: DEFAULTS.late_min },
  { key: "overdue_min", label: "Overdue after (min)", placeholder: DEFAULTS.overdue_min },
  { key: "margin_pct", label: "Or % of the leg, if longer", placeholder: "off" },
  { key: "station_max_min", label: "Too long in a station (min)", placeholder: DEFAULTS.station_max_min, max: 4320 },
  { key: "check_min", label: "\u201cSeems OK\u201d lasts (min)", placeholder: DEFAULTS.check_min },
];
const margins = (race) => Object.fromEntries(MARGINS.map(({ key }) => [key, race[key] || ""]));

const PACES = [
  { key: "baseline_mph", label: "Expected pace", hint: "used for the first leg", placeholder: "e.g. 17:00" },
  { key: "fast_mph", label: "Too fast", hint: "faster between two stations is questioned", placeholder: "automatic" },
  { key: "gate_mph", label: "Fastest reasonable to the next gate", hint: "behind if it would take more", placeholder: "off" },
  { key: "finish_mph", label: "Fastest reasonable to the finish", hint: "over many hours, rest included", placeholder: "off" },
];
const paces = (race) => Object.fromEntries(PACES.map(({ key }) => [key, formatPace(race[key], "")]));

function RaceForm({ race, count, eventId, tz, onDone }) {
  const [form, setForm] = useState(() => race
    ? { name: race.name, label: race.label, color: race.color || RACE_COLORS[0], start_time: toEventLocalInput(race.start_time, tz), pace_source: race.pace_source || "Own", ...paces(race), ...margins(race) }
    : { name: "", label: "", color: RACE_COLORS[count % RACE_COLORS.length], start_time: "", pace_source: "Own", ...paces({}), ...margins({}) });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const late = Number(form.late_min) || DEFAULTS.late_min, overdue = Number(form.overdue_min) || DEFAULTS.overdue_min;
  const save = async () => {
    // a pace that was not touched keeps its exact value
    const mph = Object.fromEntries(PACES.map(({ key }) => [key, race && form[key] === formatPace(race[key], "") ? race[key] : parsePace(form[key])]));
    const bad = PACES.find(({ key }) => mph[key] === null);
    if (bad) { setError(`${bad.label}: enter minutes and seconds per mile, for example 17:30.`); return; }
    for (const key of ["baseline_mph", "gate_mph", "finish_mph"]) {
      if (mph.fast_mph && mph[key] >= mph.fast_mph) { setError(`\u201cToo fast\u201d has to be faster than \u201c${PACES.find((x) => x.key === key).label.toLowerCase()}\u201d.`); return; }
    }
    if (form.pace_source === "Course" && !mph.baseline_mph) { setError("Enter the expected pace, or project with each bib's own."); return; }
    if (overdue < late) { setError(`Overdue (${overdue} min) cannot come before late (${late} min).`); return; }
    const data = { ...form, ...mph, name: form.name.trim(), label: form.label.trim(), start_time: fromEventLocalInput(form.start_time, tz) };
    MARGINS.forEach(({ key }) => { data[key] = Number(form[key]) || 0; });
    try {
      if (race) await db.races.update(race.id, data);
      else await db.races.create({ ...data, event_id: eventId, sort_order: count });
      onDone();
    } catch (e) { setError(e?.response?.message || e.message || "Could not save the race."); }
  };
  return (
    <div data-race-form className="bg-gray-900 border border-cyan-500/30 rounded-xl p-5 space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label className="text-xs text-gray-400 mb-1 block">Race name *</label><input autoFocus value={form.name} onChange={set("name")} placeholder="Half Marathon" className={field} /></div>
        <div><label className="text-xs text-gray-400 mb-1 block">Short label <span className="text-gray-600">(shown next to bibs)</span></label><input value={form.label} maxLength={12} onChange={set("label")} placeholder="HALF" className={field} /></div>
        <div><label className="text-xs text-gray-400 mb-1 block">Start <span className="text-gray-600">({getTzAbbr(tz, form.start_time ? new Date(fromEventLocalInput(form.start_time, tz)) : new Date())})</span></label><input type="datetime-local" value={form.start_time} onChange={set("start_time")} className={field} /></div>
        <div><label className="text-xs text-gray-400 mb-1 block">Color</label>
          <div className="flex gap-2 pt-1.5">{RACE_COLORS.map((c) => <button key={c} type="button" title={c} onClick={() => setForm((f) => ({ ...f, color: c }))} className={`w-6 h-6 rounded-full border ${form.color === c ? "ring-2 ring-white border-gray-900" : "border-gray-600"}`} style={{ background: c }} />)}</div>
        </div>
      </div>
      <fieldset className="border-t border-gray-800 pt-3">
        <legend className="text-xs text-gray-400 pr-2">Paces, in minutes per mile</legend>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          {PACES.map(({ key, label, hint, placeholder }) => (
            <div key={key}><label className="text-xs text-gray-400 mb-1 block">{label} <span className="text-gray-600 block">{hint}</span></label>
              <input aria-label={label} value={form[key]} onChange={set(key)} placeholder={placeholder} className={field} /></div>
          ))}
        </div>
        <label className="text-xs text-gray-400 mt-3 block sm:w-1/2">After the first leg, project with
          <select aria-label="Project with" value={form.pace_source} onChange={set("pace_source")} className={`${field} mt-1`}>
            <option value="Own">Each bib's own pace on their last leg</option>
            <option value="Course">The race's expected pace, for everybody</option>
          </select>
        </label>
      </fieldset>
      <fieldset className="border-t border-gray-800 pt-3">
        <legend className="text-xs text-gray-400 pr-2">Timing: minutes past the expected arrival at the next station</legend>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          {MARGINS.map(({ key, label, placeholder, max }) => (
            <div key={key}><label className="text-xs text-gray-500 mb-1 block">{label}</label>
              <input type="number" min="0" max={max || (key === "margin_pct" ? 500 : 1440)} aria-label={label} value={form[key]} onChange={set(key)} placeholder={String(placeholder)} className={field} /></div>
          ))}
        </div>
      </fieldset>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-3">
        <button onClick={save} disabled={!form.name.trim()} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm">{race ? "Save race" : "Add race"}</button>
        <button onClick={onDone} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
      </div>
    </div>
  );
}

export default function Races() {
  const { activeEvent, activeEventId, races } = useEvent();
  const { canEdit } = useAccess();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const [stations, setStations] = useState([]);
  const [stops, setStops] = useState([]);
  const [bibs, setBibs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);     // race id or "new"

  const load = async () => {
    if (!activeEventId) { setLoading(false); return; }
    try {
      const [st, sp, ps] = await Promise.all([
        db.aideStations.filter({ event_id: activeEventId }, "sort_order"),
        db.raceStops.filter({ event_id: activeEventId }, "position"),
        db.participants.filter({ event_id: activeEventId }),
      ]);
      setStations(st); setStops(sp); setBibs(ps);
    } catch { /* offline: keep what is shown */ }
    setLoading(false);
  };
  useEffect(() => {
    load();
    const refresh = steady(load, 400);
    const offs = [db.aideStations.subscribe(refresh), db.raceStops.subscribe(refresh), db.participants.subscribe(refresh)];
    return () => { refresh.stop(); offs.forEach((f) => f()); };
  }, [activeEventId]);   // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async (race) => {
    const n = bibs.filter((b) => b.race_id === race.id).length;
    if (!confirm(`Delete the race "${race.name}" and its course?\n${n ? `Its ${n} bib${n === 1 ? " stays" : "s stay"} in the event without a race.` : "It has no bibs."}`)) return;
    try { await db.races.delete(race.id); } catch (e) { alert(e?.message || "Could not delete the race."); }
  };

  if (!activeEventId) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;

  const noRace = bibs.filter((b) => !b.race_id).length;
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-white">Races</h1>
            <p className="text-gray-500 text-sm mt-1">{activeEvent?.name}{races.length > 0 && noRace > 0 ? ` · ${noRace} bib${noRace === 1 ? "" : "s"} without a race` : ""}</p>
          </div>
          {canEdit && editing !== "new" && <button onClick={() => setEditing("new")} className="flex items-center gap-2 whitespace-nowrap px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm"><Plus className="w-4 h-4" /> Add race</button>}
        </div>

        {editing === "new" && <RaceForm count={races.length} eventId={activeEventId} tz={tz} onDone={() => setEditing(null)} />}

        {races.length === 0 && editing !== "new" && !loading && (
          <div className="py-14 text-center text-gray-500 text-sm space-y-2">
            <Flag className="w-8 h-8 mx-auto opacity-30" />
            <p>No races. Bibs work without one.</p>
            {canEdit && <p className="text-xs text-gray-600 max-w-md mx-auto">Add a race to give bibs a course with stops and cutoffs. Events with several distances get one race for each.</p>}
          </div>
        )}
        {races.length > 0 && canEdit && stations.length === 0 && !loading && <p className="text-sm text-amber-400">A course is made of the event's positions. Add them under Positions / Stations, or let "Draft from a track" add them from a GPX or KML file.</p>}

        {races.map((race) => {
          const course = stops.filter((s) => s.race_id === race.id);
          const n = bibs.filter((b) => b.race_id === race.id).length;
          if (editing === race.id) return <RaceForm key={race.id} race={race} tz={tz} onDone={() => setEditing(null)} />;
          return (
            <div key={race.id} data-race={race.name} className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap"><h2 className="text-lg font-semibold text-white">{race.name}</h2><RaceTag race={race} /></div>
                  <p className="text-xs text-gray-500 mt-1">
                    {race.start_time ? `Starts ${formatEventDateTime(race.start_time, tz)}` : "No start time"} · {course.length} stop{course.length === 1 ? "" : "s"}{course.length > 1 ? `, ${course[course.length - 1].mile} mi` : ""}{race.baseline_mph > 0 ? ` · ${formatPace(race.baseline_mph)}` : ""} · {n} bib{n === 1 ? "" : "s"}
                  </p>
                </div>
                {canEdit && <div className="flex gap-3 text-gray-500">
                  <button title="Edit race" onClick={() => setEditing(race.id)} className="hover:text-cyan-400"><Edit2 className="w-4 h-4" /></button>
                  <button title="Delete race" onClick={() => remove(race)} className="hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                </div>}
              </div>
              {!loading && <CourseEditor race={race} stops={course} stations={stations} tz={tz} canEdit={canEdit} onSaved={load} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
