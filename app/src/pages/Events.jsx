import { EVENT_STATUSES } from "@/lib/choices";
import AlertSettings from "@/components/events/AlertSettings";
import AccessTable from "@/components/events/AccessTable";
import { useEffect, useState } from "react";
import { isCopy } from "@/lib/modules";
import { backupStatus, db, saveCourse } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { useAuth } from "@/components/PinGate";
import { Plus, Edit2, Trash2, X, Save, Radio, CheckCircle, Copy } from "lucide-react";
import { TIMEZONE_OPTIONS, formatEventDateTime, fromEventLocalInput, getTzAbbr, toEventLocalInput } from "@/lib/eventTime";

const STATUS_COLORS = {
  Planning: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Completed: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Archived: "bg-gray-500/10 text-gray-400 border-gray-500/20",
};

const empty = { name: "", incident_name: "", date: "", start_datetime: "", end_datetime: "", location: "", net_control_callsign: "", status: "Planning", timezone: "America/Phoenix", pin: "", notes: "", disabled_modules: [] };

export default function Events() {
  const [events, setEvents] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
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

  const openNew = () => { setForm(empty); setEditing(null); setShowForm(true); };
  // the form shows and takes times on the event's own clock
  const openEdit = (e) => { setForm({ ...e, start_datetime: toEventLocalInput(e.start_datetime, e.timezone), end_datetime: toEventLocalInput(e.end_datetime, e.timezone) }); setEditing(e.id); setShowForm(true); };

  const save = async () => {
    const data = { ...form };
    data.start_datetime = fromEventLocalInput(data.start_datetime, data.timezone);
    data.end_datetime = fromEventLocalInput(data.end_datetime, data.timezone);
    // edited on their own pages, maybe by somebody else since this form was opened
    if (editing) { delete data.discussion; delete data.conops_comms; }
    if (!backup) { delete data.backup; delete data.backup_primary; }
    if (!isAdmin) delete data.notify;
    if (editing) await db.events.update(editing, data);
    else {
      const created = await db.events.create(data);
      if (form.status === "Active") selectEvent(created.id);
    }
    setShowForm(false);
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

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white">Events</h1>
            <p className="text-gray-500 text-sm mt-1">{events.length} events · click to set active</p>
          </div>
          {isAdmin && (
            <button onClick={openNew} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm transition-all">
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
                      {!isCopy(ev) && <button title="Edit event" onClick={() => openEdit(ev)} className="p-1.5 text-gray-500 hover:text-cyan-400 transition-colors"><Edit2 className="w-4 h-4" /></button>}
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

      {showForm && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
              <h2 className="text-lg font-semibold text-white">{editing ? "Edit Event" : "New Event"}</h2>
              <button onClick={() => setShowForm(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Event Name *", key: "name", placeholder: "LA Marathon 2026" },
                  { label: "Incident Name", key: "incident_name", placeholder: "LAMA26" },
                  { label: "Start Date/Time", key: "start_datetime", type: "datetime-local" },
                  { label: "End Date/Time", key: "end_datetime", type: "datetime-local" },
                  { label: "Location", key: "location", placeholder: "Los Angeles, CA" },
                  { label: "Net Control", key: "net_control_callsign", placeholder: "W6NET" },
                ].map(({ label, key, placeholder, type: inputType }) => (
                  <div key={key} className={inputType ? "col-span-2 sm:col-span-1" : ""}>
                    <label className="text-xs text-gray-400 mb-1 block">{label}</label>
                    <input
                      type={inputType || "text"}
                      value={form[key] || ""}
                      onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                      placeholder={placeholder}
                      className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50"
                    />
                  </div>
                ))}
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 mb-1 block">Bib tracking</label>
                  <select aria-label="Bib tracking" value={form.tracking || "Seen"} onChange={e => setForm(f => ({ ...f, tracking: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                    <option value="Seen">Seen only: one tap when a bib passes a station</option>
                    <option value="InOut">In and out: a time for arriving and one for leaving</option>
                  </select>
                </div>
                {[["offline_paper_min", "Offline: paper log after (min)", 15], ["offline_radio_min", "Offline: read out by radio after (min)", 60]].map(([key, label, usual]) => (
                  <div key={key}><label className="text-xs text-gray-400 mb-1 block">{label}</label>
                    <input type="number" min="1" max="1440" aria-label={label} placeholder={String(usual)} value={form[key] || ""} onChange={e => setForm(f => ({ ...f, [key]: Number(e.target.value) || 0 }))}
                      className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" /></div>
                ))}
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 mb-1 block">Messages sent by net control</label>
                  <select aria-label="Messages sent by net control" value={form.nco_needs_ack ? "1" : ""} onChange={e => setForm(f => ({ ...f, nco_needs_ack: !!e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                    <option value="">Need no ACK</option>
                    <option value="1">Need an ACK, like all others</option>
                  </select>
                </div>
                {backup && <div className="col-span-2">
                  <label className="text-xs text-gray-400 mb-1 block">Backup server</label>
                  <select aria-label="Backup server" value={form.backup ? "1" : ""} onChange={e => setForm(f => ({ ...f, backup: !!e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                    <option value="">No copy</option>
                    <option value="1">Keep a copy on the backup server</option>
                  </select>
                  {form.backup && backup.keys.length > 1 && <label className="block mt-3 text-xs text-gray-400">Where net control goes on when this server is gone
                    <select aria-label="Where net control goes on" value={form.backup_primary || ""} onChange={e => setForm(f => ({ ...f, backup_primary: e.target.value }))}
                      className="mt-1 w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                      <option value="">Not chosen</option>
                      {backup.keys.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                    </select>
                  </label>}
                </div>}
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 mb-1 block">Timezone</label>
                  <select value={form.timezone || "America/Phoenix"} onChange={e => setForm(f => ({ ...f, timezone: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                    {(TIMEZONE_OPTIONS || []).map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-gray-400 mb-1 block">Event PIN <span className="text-gray-600">(leave blank for open access)</span></label>
                  <input
                    type="text"
                    value={form.pin || ""}
                    onChange={e => setForm(f => ({ ...f, pin: e.target.value }))}
                    placeholder="e.g. 1234"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-cyan-500/50"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Status</label>
                <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
                  {EVENT_STATUSES.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Documents URL <span className="text-gray-600">(OneDrive, Google Drive, etc.)</span></label>
                <input
                  type="url"
                  value={form.documents_url || ""}
                  onChange={e => setForm(f => ({ ...f, documents_url: e.target.value }))}
                  placeholder="https://drive.google.com/..."
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Notes</label>
                <textarea value={form.notes || ""} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none resize-none" />
              </div>
              {isAdmin && (
                <AccessTable event={form} onChange={(x) => setForm(f => ({ ...f, ...x }))} />
              )}
              {isAdmin && editing && <AlertSettings eventId={editing} value={form.notify} onChange={(notify) => setForm(f => ({ ...f, notify }))} />}
            </div>
            <div className="px-6 py-4 border-t border-gray-800 flex justify-end gap-3">
              <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
              <button onClick={save} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm">
                <Save className="w-4 h-4" /> Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}