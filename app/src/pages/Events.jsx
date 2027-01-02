import EventEditor from "@/components/events/EventEditor";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { isCopy } from "@/lib/modules";
import { backupStatus, db, saveCourse } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { useAuth } from "@/components/PinGate";
import { Plus, Edit2, Trash2, CheckCircle, Copy } from "lucide-react";
import { formatEventDateTime, fromEventLocalInput, getTzAbbr, toEventLocalInput } from "@/lib/eventTime";

const STATUS_COLORS = {
  Planning: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Completed: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Archived: "bg-gray-500/10 text-gray-400 border-gray-500/20",
};

const empty = { name: "", incident_name: "", date: "", start_datetime: "", end_datetime: "", location: "", net_control_callsign: "", status: "Planning", timezone: "America/Phoenix", pin: "", notes: "", disabled_modules: [] };

export default function Events() {
  const [events, setEvents] = useState([]);
  // which event is open is in the address, so the browser's Back returns to the list
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate(), location = useLocation();
  const open = params.get("edit");
  const [loading, setLoading] = useState(true);
  const { activeEventId, selectEvent, loadEvents } = useEvent() || {};
  const auth = useAuth();
  const isAdmin = auth?.isAdmin ?? false;

  const load = async () => {
    setLoading(true);
    setEvents(await db.events.list("-date"));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);
  // the switch for the backup server is only there when one was set up (ECS Configuration)
  const [backup, setBackup] = useState(null);
  useEffect(() => { if (isAdmin) backupStatus().then((s) => setBackup(s.main), () => {}); }, [isAdmin]);

  const openEditor = (id) => { window.scrollTo(0, 0); setParams({ edit: id }, { state: { fromList: true } }); };
  const close = () => { if (location.state?.fromList) navigate(-1); else setParams({}, { replace: true }); };

  const save = async (form) => {
    const data = { ...form };
    data.start_datetime = fromEventLocalInput(data.start_datetime, data.timezone);
    data.end_datetime = fromEventLocalInput(data.end_datetime, data.timezone);
    // edited on their own pages, maybe by somebody else since this form was opened
    if (open !== "new") { delete data.discussion; delete data.conops_comms; }
    if (!backup) { delete data.backup; delete data.backup_primary; }
    if (!isAdmin) delete data.notify;
    if (open !== "new") await db.events.update(open, data);
    else {
      const created = await db.events.create(data);
      if (form.status === "Active") selectEvent(created.id);
    }
    close();
    load();
    loadEvents();
  };

  const del = async (id) => {
    const ev = events.find(e => e.id === id);
    const typed = prompt(`Delete "${ev.name}" and EVERYTHING in it: log, operators, positions, assignments, bibs, requests, bulletins and map overlays?\n\nThis cannot be undone. Type the event name to delete it:`);
    if (typed === null) return;
    if (typed.trim() !== ev.name.trim()) { alert("That is not the event's name. Nothing was deleted."); return; }
    await db.events.delete(id);
    load();
    loadEvents();
  };

  const activate = (id) => {
    selectEvent(id);
  };

  const duplicate = async (ev) => {
    if (!window.confirm(`Duplicate "${ev.name}"? Frequencies, positions, operators, assignments, races with their courses, NCO tasks, and map overlays are copied. The log, requests, bibs and bulletins are not. The copy gets a new PIN.`)) return;
    // Create new event (reset date and status to Planning)
    const newEvent = await db.events.create({
      name: ev.name + " (Copy)",
      incident_name: ev.incident_name,
      location: ev.location,
      net_control_callsign: ev.net_control_callsign,
      status: "Planning",
      timezone: ev.timezone || "America/Phoenix",
      pin: String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000),   // never an open copy
      tracking: ev.tracking,
      nco_needs_ack: ev.nco_needs_ack,
      offline_paper_min: ev.offline_paper_min,
      offline_radio_min: ev.offline_radio_min,
      notes: ev.notes,
      discussion: ev.discussion,
      conops_comms: ev.conops_comms,
      documents_url: ev.documents_url,
      disabled_modules: ev.disabled_modules || [],
      module_access: ev.module_access || null,
    });
    const newId = newEvent.id;
    const strip = ({ id, created_date, updated_date, created_by, ...rest }) => rest;
    const [operators, stations, assignments, frequencies, overlays, races, stops, ncoTasks] = await Promise.all([
      db.operators.filter({ event_id: ev.id }),
      db.aideStations.filter({ event_id: ev.id }),
      db.assignments.filter({ event_id: ev.id }),
      db.frequencies.filter({ event_id: ev.id }),
      db.eventOverlays.filter({ event_id: ev.id }),
      db.races.filter({ event_id: ev.id }),
      db.raceStops.filter({ event_id: ev.id }, "position"),
      db.ncoTasks.filter({ event_id: ev.id }),
    ]);
    const opIdMap = {}, stationIdMap = {};
    // Create frequencies first and build an old-ID → new-ID map
    const freqIdMap = {};
    for (const f of frequencies) {
      const newFreq = await db.frequencies.create({ ...strip(f), event_id: newId });
      freqIdMap[f.id] = newFreq.id;
    }
    for (const o of operators) opIdMap[o.id] = (await db.operators.create({ ...strip(o), event_id: newId })).id;
    // who is alerted points at operators, which are new ones here
    if (isAdmin && ev.notify) {
      const lists = Object.fromEntries(Object.entries(ev.notify.lists || {}).map(([k, l]) => [k, { ...l, who: Object.fromEntries(Object.entries(l.who || {}).filter(([id]) => opIdMap[id]).map(([id, how]) => [opIdMap[id], how])) }]));
      await db.events.update(newId, { notify: { ...ev.notify, lists } });
    }
    // Remap frequency IDs on stations so they reference the new event's frequencies
    for (const s of stations) {
      stationIdMap[s.id] = (await db.aideStations.create({
        ...strip(s),
        event_id: newId,
        primary_frequency_id: freqIdMap[s.primary_frequency_id] || null,
        backup_frequency_id: freqIdMap[s.backup_frequency_id] || null,
      })).id;
    }
    for (const a of assignments) await db.assignments.create({ ...strip(a), event_id: newId, status: "Scheduled", operator_id: opIdMap[a.operator_id] || "", station_id: stationIdMap[a.station_id] || "" });
    // times belong to the old dates, so races come over without a start and courses without cutoffs
    for (const r of races) {
      const copy = await db.races.create({ ...strip(r), event_id: newId, start_time: "" });
      const course = stops.filter(s => s.race_id === r.id).map(s => ({ station_id: stationIdMap[s.station_id], mile: s.mile, cutoff: "" }));
      if (course.length) await saveCourse(copy.id, course);
    }
    for (const x of ncoTasks) await db.ncoTasks.create({ ...strip(x), event_id: newId, since: new Date().toISOString(), done_slot: "", done_at: "", done_by: "" });
    for (const o of overlays) await db.eventOverlays.create({ ...strip(o), event_id: newId });
    load();
    loadEvents();
  };

  const edited = events.find((e) => e.id === open);
  if (isAdmin && open && (open === "new" || (edited && !isCopy(edited)))) {
    // the form shows and takes times on the event's own clock
    const initial = edited ? { ...edited, start_datetime: toEventLocalInput(edited.start_datetime, edited.timezone), end_datetime: toEventLocalInput(edited.end_datetime, edited.timezone) } : empty;
    return <EventEditor key={open} initial={initial} editing={edited?.id} isAdmin={isAdmin} backup={backup} onSave={save} onClose={close} />;
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white">Events</h1>
            <p className="text-gray-500 text-sm mt-1">{events.length} events · click to set active</p>
          </div>
          {isAdmin && (
            <button onClick={() => openEditor("new")} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm transition-all">
              <Plus className="w-4 h-4" /> New Event
            </button>
          )}
        </div>

        <div className="space-y-3">
          {loading ? (
            [0, 1].map(i => <div key={i} className="h-24 bg-gray-900 border border-gray-800 rounded-xl animate-pulse" />)
          ) : events.length === 0 ? (
            <div className="py-16 text-center text-gray-600">No events yet. Create your first event to get started.</div>
          ) : events.map(ev => {
            const isActive = ev.id === activeEventId;
            return (
              <div key={ev.id} className={`bg-gray-900 border rounded-xl p-5 transition-all cursor-pointer ${isActive ? "border-cyan-500/50 ring-1 ring-cyan-500/30" : "border-gray-800 hover:border-gray-700"}`}
                onClick={() => activate(ev.id)}>
                <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    {isActive && (
                      <div className="mt-0.5 w-5 h-5 rounded-full bg-cyan-500/20 flex items-center justify-center flex-shrink-0">
                        <CheckCircle className="w-3.5 h-3.5 text-cyan-400" />
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h3 className="text-white font-semibold">{ev.name}</h3>
                        {isActive && <span className="text-xs font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-2 py-0.5 rounded-full">ACTIVE</span>}
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs border ${STATUS_COLORS[ev.status]}`}>{ev.status}</span>
                        {ev.copy && <span data-copy className="inline-block px-2 py-0.5 rounded-full text-xs border border-gray-700 text-gray-400">{ev.copy.local ? `Net control works here since ${formatEventDateTime(ev.copy.local.at, ev.timezone, false)}` : `Copy from the main server, ${formatEventDateTime(ev.copy.at, ev.timezone, false)}`}</span>}
                      </div>
                      <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-500">
                        {ev.incident_name && <span>Incident: <span className="text-gray-300">{ev.incident_name}</span></span>}
                        {ev.start_datetime && <span>Start: <span className="text-gray-300">{formatEventDateTime(ev.start_datetime, ev.timezone || "America/Phoenix")}</span></span>}
                        {ev.end_datetime && <span>End: <span className="text-gray-300">{formatEventDateTime(ev.end_datetime, ev.timezone || "America/Phoenix")}</span></span>}
                        {ev.location && <span>Location: <span className="text-gray-300">{ev.location}</span></span>}
                        {ev.timezone && <span>TZ: <span className="text-gray-300">{getTzAbbr(ev.timezone)}</span></span>}
                        {ev.net_control_callsign && <span>Net Control: <span className="text-cyan-400 font-mono font-bold">{ev.net_control_callsign}</span></span>}
                        {isAdmin && ev.pin && <span>PIN: <span className="text-amber-400 font-mono font-bold">{ev.pin}</span></span>}
                        {isAdmin && !ev.pin && <span className="text-gray-700 italic">No PIN</span>}

                      </div>
                      {ev.notes && <p className="text-xs text-gray-600 mt-1.5">{ev.notes}</p>}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-1 flex-shrink-0 ml-auto sm:ml-4" onClick={e => e.stopPropagation()}>
                      {!isCopy(ev) && <button title="Edit event" onClick={() => openEditor(ev.id)} className="p-1.5 text-gray-500 hover:text-cyan-400 transition-colors"><Edit2 className="w-4 h-4" /></button>}
                      <button onClick={() => duplicate(ev)} className="p-1.5 text-gray-500 hover:text-violet-400 transition-colors" title="Duplicate event"><Copy className="w-4 h-4" /></button>
                      <button onClick={() => del(ev.id)} className="p-1.5 text-gray-500 hover:text-red-400 transition-colors"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
}