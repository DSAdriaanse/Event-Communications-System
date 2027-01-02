import { ASSIGNMENT_STATUSES } from "@/lib/choices";
import NetNote, { FromNet } from "@/components/NetNote";
import { onResync } from "@/api/live";
import { useList } from "@/lib/site";
import ListSelect from "@/components/ListSelect";
import { useEffect, useState } from "react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { Plus, Edit2, Trash2, X, Save, ChevronDown, ChevronRight, Radio, User } from "lucide-react";
import { formatEventSpan, fromEventLocalInput, toEventLocalInput } from "@/lib/eventTime";

const STATUS_COLORS = {
  Scheduled: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Completed: "bg-gray-500/10 text-gray-400 border-gray-500/20",
  Cancelled: "bg-red-500/10 text-red-400 border-red-500/20",
};

const ROLE_COLORS = {
  "Net Control Operator": "text-cyan-400",
  "Station Operator": "text-emerald-400",
  "Liaison": "text-violet-400",
  "Floater": "text-amber-400",
  "Backup": "text-gray-400",
};

const empty = { operator_callsign: "", station_name: "", role: "", start_time: "", end_time: "", status: "Scheduled", notes: "" };

export default function Assignments() {
  const roles = useList("role");
  const [assignments, setAssignments] = useState([]);
  const [operators, setOperators] = useState([]);
  const [stations, setStations] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState("All");
  const [collapsed, setCollapsed] = useState({});
  const [groupBy, setGroupBy] = useState("station"); // "station" | "operator"
  const [copyTimes, setCopyTimes] = useState(false);
  const { activeEventId, activeEvent } = useEvent();

  const load = async () => {
    setLoading(true);
    let got;
    const E = activeEventId ? { event_id: activeEventId } : {};
    try { got = await Promise.all([
      db.assignments.filter(E),
      db.operators.filter(E),
      db.aideStations.filter(E),
    ]); } catch { setLoading(false); return; }       // no connection: keep what is there
    const [a, o, s] = got;
    setAssignments(a);
    setOperators(o);
    setStations(s);
    setLoading(false);
  };
  useEffect(() => { load(); return onResync(load); }, [activeEventId]);

  const tz = activeEvent?.timezone || "America/Phoenix";

  const openNew = () => { setForm({ ...empty, role: roles[0] || "" }); setEditing(null); setShowForm(true); setCopyTimes(false); };
  const openEdit = (a) => {
    setForm({ ...a, start_time: toEventLocalInput(a.start_time, tz), end_time: toEventLocalInput(a.end_time, tz) });
    setEditing(a.id);
    setShowForm(true);
    setCopyTimes(false);
  };
  const del = async (id) => { if (confirm("Delete assignment?")) { await db.assignments.delete(id); load(); } };

  const save = async () => {
    const data = {
      ...form,
      event_id: activeEventId,
      start_time: form.start_time ? fromEventLocalInput(form.start_time, tz) : "",
      end_time: form.end_time ? fromEventLocalInput(form.end_time, tz) : "",
    };
    if (editing) await db.assignments.update(editing, data);
    else await db.assignments.create(data);
    if (copyTimes && (data.start_time || data.end_time)) {
      const others = assignments.filter(a => a.id !== editing && a.event_id === activeEventId);
      await Promise.all(others.map(a => db.assignments.update(a.id, {
        start_time: data.start_time || a.start_time,
        end_time: data.end_time || a.end_time,
      })));
    }
    setShowForm(false); load();
  };

  const toggleCollapse = (stationName) => {
    setCollapsed(prev => ({ ...prev, [stationName]: !prev[stationName] }));
  };

  // in the order of time, those without a start at the end
  const startOf = (a) => Date.parse(a.start_time) || Infinity;
  const filtered = assignments.filter(a => filterStatus === "All" || a.status === filterStatus).sort((a, b) => (startOf(a) === startOf(b) ? 0 : startOf(a) - startOf(b)));

  // ── By Station ───────────────────────────────────────────────────────────
  const stationOrder = [...stations].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const groupedByStation = {};
  stationOrder.forEach(s => { groupedByStation[s.name] = []; });
  const noStation = [];
  filtered.forEach(a => {
    if (groupedByStation[a.station_name] !== undefined) groupedByStation[a.station_name].push(a);
    else noStation.push(a);
  });
  const stationsToShow = stationOrder.filter(s => groupedByStation[s.name]?.length > 0);

  // ── By Operator ──────────────────────────────────────────────────────────
  const groupedByOperator = {};
  filtered.forEach(a => {
    const key = a.operator_callsign || "Unknown";
    if (!groupedByOperator[key]) groupedByOperator[key] = [];
    groupedByOperator[key].push(a);
  });
  // Sort operators alphabetically by callsign
  const operatorGroups = Object.keys(groupedByOperator).sort().map(callsign => {
    const op = operators.find(o => o.callsign === callsign);
    return { callsign, fullName: op?.full_name || "", assignments: groupedByOperator[callsign] };
  });

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white">Personnel Assignments</h1>
            <p className="text-gray-500 text-sm mt-1">{assignments.length} total assignments{activeEvent ? ` · ${activeEvent.name}` : ""}</p>
          </div>
          <button onClick={openNew} className="edit-only flex items-center gap-2 whitespace-nowrap px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm">
            <Plus className="w-4 h-4" /> New Assignment
          </button>
        </div>

        {/* Filter + Group toggle */}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="flex gap-2 flex-wrap">
            {["All", ...ASSIGNMENT_STATUSES].map(s => (
              <button key={s} onClick={() => setFilterStatus(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${filterStatus === s ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/30" : "bg-gray-800 text-gray-400 hover:text-white"}`}>
                {s}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 bg-gray-900 border border-gray-800 rounded-lg p-1">
            <button onClick={() => setGroupBy("station")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${groupBy === "station" ? "bg-cyan-500/20 text-cyan-400" : "text-gray-500 hover:text-white"}`}>
              <Radio className="w-3.5 h-3.5" /> By Station
            </button>
            <button onClick={() => setGroupBy("operator")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${groupBy === "operator" ? "bg-cyan-500/20 text-cyan-400" : "text-gray-500 hover:text-white"}`}>
              <User className="w-3.5 h-3.5" /> By Operator
            </button>
          </div>
        </div>

        {/* Grouped list */}
        <NetNote col="assignments" event={activeEvent} />
        {loading ? (
          <div className="p-8 text-center text-gray-600">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-gray-600">No assignments found</div>
        ) : groupBy === "station" ? (
          <div className="space-y-3">
            {stationsToShow.map(station => {
              const stationAssignments = groupedByStation[station.name] || [];
              if (stationAssignments.length === 0) return null;
              const isOpen = !collapsed[station.name];
              return (
                <div key={station.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                  <button onClick={() => toggleCollapse(station.name)}
                    className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-gray-800/50 transition-colors text-left">
                    {isOpen ? <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-500 flex-shrink-0" />}
                    <span className="text-cyan-400 font-bold font-mono text-sm whitespace-nowrap">{station.station_id}</span>
                    <span className="flex-1 min-w-[7rem] sm:flex-none text-white font-semibold text-sm">{station.name}</span>
                    <span className="hidden sm:inline text-gray-500 text-xs ml-1">— {station.type}</span>
                    <span className="ml-auto whitespace-nowrap text-xs text-gray-500 bg-gray-800 px-2 py-0.5 rounded-full">
                      {stationAssignments.length} {stationAssignments.length === 1 ? "operator" : "operators"}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-gray-800">
                      <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(0,1.4fr)_4.5rem] gap-3 px-6 py-2 text-xs text-gray-600 font-medium uppercase tracking-wider bg-gray-950/40">
                        <span>Operator</span><span>Role</span><span>Status</span><span>Time</span><span className="edit-grip text-right">Actions</span>
                      </div>
                      {stationAssignments.map(a => (
                        <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(0,1.4fr)_4.5rem] gap-3 px-4 md:px-6 py-3 border-t border-gray-800/40 hover:bg-gray-800/30 transition-colors items-center">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 md:contents">
                          <span className="text-cyan-400 font-bold font-mono text-sm">{a.operator_callsign}</span><FromNet row={a} tz={tz} />
                          <span className={`text-sm font-medium ${ROLE_COLORS[a.role] || "text-gray-400"}`}>{a.role}</span>
                          <span className="basis-full h-0 md:hidden" />
                          <span><span className={`inline-block px-2 py-0.5 rounded-full text-xs border ${STATUS_COLORS[a.status]}`}>{a.status}</span></span>
                          <span data-span className="text-gray-400 text-xs">{formatEventSpan(a.start_time, a.end_time, tz) || "—"}</span>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => openEdit(a)} className="edit-only p-1.5 text-gray-500 hover:text-cyan-400"><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => del(a.id)} className="edit-only p-1.5 text-gray-500 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {noStation.length > 0 && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <button onClick={() => toggleCollapse("__unmatched__")}
                  className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-gray-800/50 transition-colors text-left">
                  {!collapsed["__unmatched__"] ? <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-500 flex-shrink-0" />}
                  <span className="text-amber-400 font-semibold text-sm">Other / Unmatched Stations</span>
                  <span className="ml-auto whitespace-nowrap text-xs text-gray-500 bg-gray-800 px-2 py-0.5 rounded-full">{noStation.length}</span>
                </button>
                {!collapsed["__unmatched__"] && (
                  <div className="border-t border-gray-800">
                    <div className="hidden md:grid md:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(0,1.4fr)_4.5rem] gap-3 px-6 py-2 text-xs text-gray-600 font-medium uppercase tracking-wider bg-gray-950/40">
                      <span>Operator</span><span>Station</span><span>Role</span><span>Status</span><span>Time</span><span className="edit-grip text-right">Actions</span>
                    </div>
                    {noStation.map(a => (
                      <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(0,1.4fr)_4.5rem] gap-3 px-4 md:px-6 py-3 border-t border-gray-800/40 hover:bg-gray-800/30 transition-colors items-center">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 md:contents">
                        <span className="text-cyan-400 font-bold font-mono text-sm">{a.operator_callsign}</span><FromNet row={a} tz={tz} />
                        <span className="text-white text-sm">{a.station_name || "—"}</span>
                        <span className={`text-sm font-medium ${ROLE_COLORS[a.role] || "text-gray-400"}`}>{a.role}</span>
                        <span className="basis-full h-0 md:hidden" />
                        <span><span className={`inline-block px-2 py-0.5 rounded-full text-xs border ${STATUS_COLORS[a.status]}`}>{a.status}</span></span>
                        <span data-span className="text-gray-400 text-xs">{formatEventSpan(a.start_time, a.end_time, tz) || "—"}</span>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button onClick={() => openEdit(a)} className="edit-only p-1.5 text-gray-500 hover:text-cyan-400"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => del(a.id)} className="edit-only p-1.5 text-gray-500 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* ── By Operator ── */
          <div className="space-y-3">
            {operatorGroups.map(({ callsign, fullName, assignments: opAssignments }) => {
              const key = `op_${callsign}`;
              const isOpen = !collapsed[key];
              return (
                <div key={callsign} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                  <button onClick={() => toggleCollapse(key)}
                    className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-gray-800/50 transition-colors text-left">
                    {isOpen ? <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-500 flex-shrink-0" />}
                    <span className="text-cyan-400 font-bold font-mono text-sm">{callsign}</span>
                    {fullName && <span className="flex-1 min-w-[7rem] sm:flex-none text-white font-semibold text-sm">{fullName}</span>}
                    <span className="ml-auto whitespace-nowrap text-xs text-gray-500 bg-gray-800 px-2 py-0.5 rounded-full">
                      {opAssignments.length} {opAssignments.length === 1 ? "assignment" : "assignments"}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-gray-800">
                      <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(0,1.4fr)_4.5rem] gap-3 px-6 py-2 text-xs text-gray-600 font-medium uppercase tracking-wider bg-gray-950/40">
                        <span>Station</span><span>Role</span><span>Status</span><span>Time</span><span className="edit-grip text-right">Actions</span>
                      </div>
                      {opAssignments.map(a => (
                        <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_minmax(0,1.4fr)_4.5rem] gap-3 px-4 md:px-6 py-3 border-t border-gray-800/40 hover:bg-gray-800/30 transition-colors items-center">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 md:contents">
                          <span className="text-white text-sm font-medium">{a.station_name || "—"}</span>
                          <span className={`text-sm font-medium ${ROLE_COLORS[a.role] || "text-gray-400"}`}>{a.role}</span>
                          <span className="basis-full h-0 md:hidden" />
                          <span><span className={`inline-block px-2 py-0.5 rounded-full text-xs border ${STATUS_COLORS[a.status]}`}>{a.status}</span></span>
                          <span data-span className="text-gray-400 text-xs">{formatEventSpan(a.start_time, a.end_time, tz) || "—"}</span>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => openEdit(a)} className="edit-only p-1.5 text-gray-500 hover:text-cyan-400"><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => del(a.id)} className="edit-only p-1.5 text-gray-500 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
              <h2 className="text-lg font-semibold text-white">{editing ? "Edit Assignment" : "New Assignment"}</h2>
              <button onClick={() => setShowForm(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Operator Callsign *</label>
                <select value={form.operator_callsign} onChange={e => setForm(f => ({ ...f, operator_callsign: e.target.value }))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
                  <option value="">— Select Operator —</option>
                  {operators.map(o => <option key={o.id} value={o.callsign}>{o.callsign} — {o.full_name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Station *</label>
                <select value={form.station_name} onChange={e => setForm(f => ({ ...f, station_name: e.target.value }))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
                  <option value="">— Select Station —</option>
                  {stations.map(s => <option key={s.id} value={s.name}>{s.station_id} — {s.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Role</label>
                  <ListSelect list="role" aria-label="Role" value={form.role} onChange={v => setForm(f => ({ ...f, role: v }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Status</label>
                  <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
                    {ASSIGNMENT_STATUSES.map(v => <option key={v}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Start Time</label>
                  <input type="datetime-local" value={form.start_time || ""} onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">End Time</label>
                  <input type="datetime-local" value={form.end_time || ""} onChange={e => setForm(f => ({ ...f, end_time: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none" />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none group">
                <input type="checkbox" checked={copyTimes} onChange={e => setCopyTimes(e.target.checked)}
                  className="w-4 h-4 rounded accent-cyan-500 cursor-pointer" />
                <span className="text-xs text-gray-400 group-hover:text-gray-200 transition-colors">Copy these times to all other assignments</span>
              </label>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Notes</label>
                <textarea value={form.notes || ""} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none resize-none" />
              </div>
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