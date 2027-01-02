import Waiting from "@/components/Waiting";
import { useOutbox } from "@/lib/outbox";
import { withEntries } from "@/lib/waitingRows";
import { isNetRow } from "@/lib/netRows";
import NetNote, { FromNet } from "@/components/NetNote";
import { steady } from "@/lib/steady";
import { useAuth } from "@/components/PinGate";
import Outbox from "@/components/bibtracker/Outbox";
import { enterOther } from "@/lib/sightings";
import { myCallsign } from "@/lib/useNcoTasks";
import { useList } from "@/lib/site";
import ListSelect from "@/components/ListSelect";
import { useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { db, reconcileRequest } from "@/api/ecs";
import { useLinkedItem } from "@/lib/linked";
import { useEvent } from "@/components/EventContext";
import { Plus, Loader2, X, ListChecks } from "lucide-react";
import { knownOperators, knownStations, useWho, useWhoChange, who } from "@/lib/who";
import { formatEventDateTime, formatEventTime } from "@/lib/eventTime";

// small dark check mark drawn inside the selected checkbox
const CHECK_SVG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23030712' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.5l3 3 6-6.5'/%3E%3C/svg%3E")`;

const STATUSES = ["Pending", "Approved", "En Route", "Fulfilled", "Cancelled"];

const TYPE_COLORS = {
  SAG: "bg-orange-500/20 text-orange-300 border-orange-500/30",
  Food: "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  Water: "bg-blue-500/20 text-blue-300 border-blue-500/30",
  Medical: "bg-red-500/20 text-red-300 border-red-500/30",
  Logistics: "bg-purple-500/20 text-purple-300 border-purple-500/30",
  Personnel: "bg-green-500/20 text-green-300 border-green-500/30",
  Equipment: "bg-gray-500/20 text-gray-300 border-gray-500/30",
  Information: "bg-indigo-500/20 text-indigo-300 border-indigo-500/30",
  Other: "bg-slate-500/20 text-slate-300 border-slate-500/30",
};

const PRIORITY_COLORS = {
  Routine: "bg-gray-700 text-gray-300",
  Urgent: "bg-amber-500/20 text-amber-300",
  Emergency: "bg-red-500/20 text-red-400",
};

const STATUS_COLORS = {
  Pending: "text-yellow-400",
  Approved: "text-blue-400",
  "En Route": "text-cyan-400",
  Fulfilled: "text-green-400",
  Cancelled: "text-gray-500",
};

const STATUS_ICONS = {
  Pending: "⏳",
  Approved: "✅",
  "En Route": "🚗",
  Fulfilled: "✔️",
  Cancelled: "✖",
};

const EMPTY = {
  type: "",
  item: "",
  quantity: "",
  unit: "",
  status: "Pending",
  priority: "Routine",
  requested_by: "",
  station_name: "",
  fulfilled_by: "",
  notes: "",
};

function RequestRow({ req, openEdit, deleteReq, updateStatus, showStation, tz, bulk, selected, onToggle, onAck, onSame, twin }) {
  return (
    <div data-request={req.id} data-selected={bulk ? (selected ? "1" : "0") : undefined}
      onClick={bulk && !isNetRow(req.id) ? () => onToggle(req.id) : undefined}
      className={`bg-gray-900 border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3 transition-all ${bulk ? "cursor-pointer" : ""} ${bulk && selected ? "border-cyan-500/50 bg-cyan-500/5" : req.priority === "Emergency" ? "border-red-500/40" : req.priority === "Urgent" ? "border-amber-500/30" : req.waiting ? "border-dashed border-amber-500/50" : "border-gray-800"}`}>
      {bulk && !isNetRow(req.id) && (
        <input type="checkbox" checked={!!selected} onChange={() => onToggle(req.id)} onClick={e => e.stopPropagation()}
          aria-label={`Select ${req.item}`} data-select
          style={{ backgroundImage: selected ? CHECK_SVG : "none" }}
          className={`appearance-none w-4 h-4 flex-shrink-0 rounded border cursor-pointer bg-center bg-no-repeat transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50 ${selected ? "bg-cyan-500 border-cyan-500" : "bg-gray-800 border-gray-600 hover:border-gray-400"}`} />
      )}
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <span className={`mt-0.5 px-2 py-0.5 rounded border text-xs font-bold ${TYPE_COLORS[req.type] || TYPE_COLORS.Other}`}>{req.type}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {!req.acknowledged && <span data-new title="New: nobody has acknowledged it yet" className="new-dot w-2.5 h-2.5 rounded-full bg-red-500 flex-shrink-0" />}<span className="text-white font-semibold text-sm">{req.item}</span>
            {req.quantity > 0 && <span className="text-gray-400 text-xs">{req.quantity} {req.unit}</span>}
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${PRIORITY_COLORS[req.priority]}`}>{req.priority}</span>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-500">
            {showStation && req.station_name && <span>📍 {req.station_name}</span>}
            {req.requested_by && <span>👤 {req.requested_by}</span>}
            {req.fulfilled_by && <span>✔ Fulfilled by: {req.fulfilled_by}</span>}
            <span>{formatEventDateTime(req.made_at || req.created_date, tz)}{req.made_at && Date.parse(req.created_date) - Date.parse(req.made_at) > 120000 ? <span className="text-amber-400"> received {formatEventTime(req.created_date, tz, false)}</span> : null}</span>
            {req.form_code && <span>Form {req.form_code}</span>}{req.relay_code && <span>Sheet {req.relay_code}</span>}
            {req.acknowledged_by && <span>ACK {req.acknowledged_by}</span>}
            <FromNet row={req} tz={tz} /><Waiting row={req} />
          </div>
          {req.notes && <p className="text-xs text-gray-500 mt-1 italic whitespace-pre-line">{req.notes}</p>}
          {twin && !bulk && (
            <div data-double className="mt-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-400">
              May be the same as: <b>{twin.type}, {twin.item}</b>, {formatEventTime(twin.made_at || twin.created_date, tz, false)}, {twin.status}
              <span className="edit-only flex gap-2 mt-2"><button onClick={() => onSame(req, true)} className="px-3 py-1.5 rounded-lg font-semibold bg-amber-400 text-gray-950">Same request</button><button onClick={() => onSame(req, false)} className="px-3 py-1.5 rounded-lg font-semibold bg-gray-800 text-gray-200">Keep both</button></span>
            </div>)}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className={`text-xs font-semibold ${STATUS_COLORS[req.status]}`}>{STATUS_ICONS[req.status]} {req.status}</span>
        {!bulk && !isNetRow(req.id) && <>
        {!req.acknowledged && <button onClick={() => onAck([req])} className="edit-only text-xs font-semibold text-red-400 hover:text-white border border-red-500/50 hover:bg-red-500/20 px-2 py-1 rounded">ACK</button>}
        <select value={req.status} onChange={e => updateStatus(req, e.target.value)}
          className="edit-only bg-gray-800 border border-gray-700 rounded-lg px-2 py-1 text-xs text-gray-300 focus:outline-none focus:border-cyan-500/50">
          {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <button onClick={() => openEdit(req)} className="edit-only text-gray-600 hover:text-cyan-400 transition-colors text-xs px-2 py-1 bg-gray-800 rounded">Edit</button>
        <button onClick={() => deleteReq(req.id)} title="Delete request" aria-label="Delete request" className="edit-only text-gray-600 hover:text-red-400 transition-colors"><X className="w-4 h-4" /></button>
        </>}
      </div>
    </div>
  );
}

export default function ResourceRequests() {
  const types = useList("request_type");
  const { activeEvent, activeEventId } = useEvent();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const [records, setRequests] = useState([]), outbox = useOutbox().entries, requests = withEntries("resource_requests", records, outbox, activeEventId, tz);      // with what is still on this device
  const [stations, setStations] = useState([]);
  const [operators, setOperators] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const { isAdmin } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [filterStatus, setFilterStatus] = useState("All");
  const [filterType, setFilterType] = useState("All");
  const [sortBy, setSortBy] = useState("chronological"); // "chronological" | "station"
  const [myStationOnly, setMyStationOnly] = useState(false);
  // Bulk edit: tick requests, then set their status in one go
  const [bulk, setBulk] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [bulkStatus, setBulkStatus] = useState("Fulfilled");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState(null);
  // Always a dropdown; defaults to login station if set, else ""
  const [stationFilter, setStationFilter] = useState(() => who().stationName);
  const me = useWho();
  useWhoChange((w, old) => { if (w.stationName !== old.stationName) setStationFilter(w.stationName); });

  const load = async (silent = false) => {
    if (!activeEventId) { setLoading(false); return; }
    if (!silent) setLoading(true);
    let got;
    try { got = await Promise.all([
      db.resourceRequests.filter({ event_id: activeEventId }, "-created_date"),
      db.aideStations.filter({ event_id: activeEventId }),
      db.operators.filter({ event_id: activeEventId }),
    ]); } catch { setStations((x) => (x.length ? x : knownStations(activeEventId))); setOperators((x) => (x.length ? x : knownOperators(activeEventId))); setLoading(false); return; }       // no connection: keep what is there
    const [reqs, sts, ops] = got;
    setRequests(reqs);
    setStations(sts);
    setOperators(ops);
    setLoading(false);
  };

  useEffect(() => { load(); }, [activeEventId]);

  // Live updates: refetch quietly (no spinner) when records change, e.g. from the mobile app.
  useEffect(() => {
    if (!activeEventId) return;
    const refresh = steady(() => load(true));
    const unsubs = [
      db.resourceRequests.subscribe(refresh),
      db.aideStations.subscribe(refresh),
      db.operators.subscribe(refresh),
    ];
    return () => { refresh.stop(); unsubs.forEach((u) => u()); };
  }, [activeEventId]);

  // "Needs help" on Timing opens a request that is already filled in
  useLinkedItem("data-request");
  const location = useLocation(), navigate = useNavigate();
  useEffect(() => {
    if (!location.state?.draft) return;
    setEditing(null);
    setForm({ ...EMPTY, type: types[0] || "", ...location.state.draft });
    setError(""); setShowForm(true);
    navigate(".", { replace: true, state: null });
  }, [location.state]);   // eslint-disable-line react-hooks/exhaustive-deps

  const openNew = () => {
    setEditing(null);
    setForm({
      ...EMPTY, type: types[0] || "",
      event_id: activeEventId,
      station_name: me.stationName,
      requested_by: me.callsign,
    });
    setError(""); setShowForm(true);
  };

  const openEdit = (r) => {
    setEditing(r);
    setForm({ ...r });
    setError(""); setShowForm(true);
  };

  const logEvent = (content, priority = "Routine") => {
    db.eventLogs.create({
      event_id: activeEventId,
      type: "system_event",
      content,
      priority,
      message_type: "Resource Request",
    }).catch(() => {});
  };

  const save = async () => {
    const payload = { ...form, event_id: activeEventId, quantity: form.quantity !== "" ? Number(form.quantity) : undefined };
    setError("");
    if (!payload.item.trim()) { setError("Say what is needed."); return; }
    if (editing) {
      try { await db.resourceRequests.update(editing.id, payload); } catch (e) { setError(`Not saved. ${e?.response?.message || e.message}`); return; }
      const parts = [`[Resource Request] UPDATED: ${payload.type} — ${payload.item}`];
      if (payload.station_name) parts.push(`Station: ${payload.station_name}`);
      if (payload.requested_by) parts.push(`Requested by: ${payload.requested_by}`);
      if (payload.status) parts.push(`Status: ${payload.status}`);
      logEvent(parts.join(" | "), payload.priority === "Emergency" ? "Emergency" : payload.priority === "Urgent" ? "Priority" : "Routine");
    } else {
      const r = await enterOther("request", activeEventId, payload, payload.requested_by);      // the server logs it
      if (r.refused) { setError(`Not saved. ${r.refused}`); return; }
    }
    setShowForm(false);
    load();
  };

  // a request is new until somebody acknowledges it or changes its status
  const ack = async (list) => {
    const by = myCallsign().toUpperCase() || (isAdmin ? "ADMIN" : "NCO");
    const done = await Promise.allSettled(list.map(r => db.resourceRequests.update(r.id, { acknowledged: true, acknowledged_by: by })));
    const ids = list.filter((_, i) => done[i].status === "fulfilled").map(r => r.id);
    setRequests(prev => prev.map(r => ids.includes(r.id) ? { ...r, acknowledged: true, acknowledged_by: by } : r));
  };
  const settle = async (req, same) => { try { await reconcileRequest(req.id, same); load(true); } catch (e) { alert(e.message); } };

  const updateStatus = async (req, status) => {
    try { await db.resourceRequests.update(req.id, { status }); } catch { return; }      // says so on the page
    setRequests(prev => prev.map(r => r.id === req.id ? { ...r, status, acknowledged: true } : r));
    logEvent(`[Resource Request] STATUS: ${req.type} — ${req.item} → ${status}${req.station_name ? ` | Station: ${req.station_name}` : ""}`);
  };

  const deleteReq = async (id) => {
    const req = requests.find(r => r.id === id);
    const what = req ? `${req.type}: ${req.item}${req.station_name ? ` (${req.station_name})` : ""}` : "this request";
    if (!confirm(`Delete resource request "${what}"?\nThis cannot be undone.`)) return;
    try { await db.resourceRequests.delete(id); } catch { return; }
    setRequests(prev => prev.filter(r => r.id !== id));
  };

  const filtered = requests
    .filter(r =>
      (filterStatus === "All" || r.status === filterStatus) &&
      (filterType === "All" || r.type === filterType) &&
      (!myStationOnly || !stationFilter || r.station_name === stationFilter)
    )
    .sort((a, b) => {
      if (sortBy === "station") {
        return (a.station_name || "zzz").localeCompare(b.station_name || "zzz");
      }
      return new Date(b.created_date) - new Date(a.created_date);
    });

  // Group by station name when sorting by station
  const groupedByStation = sortBy === "station"
    ? filtered.reduce((acc, r) => {
        const key = r.station_name || "(No Station)";
        if (!acc[key]) acc[key] = [];
        acc[key].push(r);
        return acc;
      }, {})
    : null;

  // Only requests that are on screen count as selected (a filter change never acts on hidden ones)
  const selected = filtered.filter(r => picked.has(r.id) && !isNetRow(r.id));
  const toggle = (id) => setPicked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const setMany = (ids, on) => setPicked(prev => { const n = new Set(prev); ids.forEach(id => on ? n.add(id) : n.delete(id)); return n; });
  const exitBulk = () => { setBulk(false); setPicked(new Set()); setBulkMsg(null); };

  const applyBulk = async () => {
    const targets = selected.filter(r => r.status !== bulkStatus);
    if (!selected.length) return;
    if (!targets.length) { setBulkMsg({ ok: true, text: `All ${selected.length} selected are already ${bulkStatus}.` }); return; }
    const skipped = selected.length - targets.length;
    if (!confirm(`Set ${targets.length} request${targets.length !== 1 ? "s" : ""} to "${bulkStatus}"?` + (skipped ? `\n(${skipped} already ${bulkStatus}, skipped.)` : ""))) return;
    setBulkBusy(true); setBulkMsg(null);
    const results = await Promise.allSettled(targets.map(r => db.resourceRequests.update(r.id, { status: bulkStatus })));
    const done = targets.filter((_, i) => results[i].status === "fulfilled");
    const failed = targets.length - done.length;
    const doneIds = new Set(done.map(r => r.id));
    setRequests(prev => prev.map(r => doneIds.has(r.id) ? { ...r, status: bulkStatus } : r));
    if (done.length) {
      const names = done.slice(0, 8).map(r => `${r.type} — ${r.item}${r.station_name ? ` (${r.station_name})` : ""}`).join("; ");
      logEvent(`[Resource Request] BULK STATUS: ${done.length} request${done.length !== 1 ? "s" : ""} → ${bulkStatus} | ${names}${done.length > 8 ? `; +${done.length - 8} more` : ""}`);
    }
    // keep only the failures ticked so they can be retried
    setPicked(new Set(targets.filter((_, i) => results[i].status === "rejected").map(r => r.id)));
    setBulkMsg(failed
      ? { ok: false, text: `${done.length} updated, ${failed} failed (still ticked so you can retry).` }
      : { ok: true, text: `${done.length} request${done.length !== 1 ? "s" : ""} set to ${bulkStatus}.` });
    setBulkBusy(false);
  };

  const fresh = requests.filter(r => !r.acknowledged);
  const openCount = requests.filter(r => !["Fulfilled", "Cancelled"].includes(r.status)).length;
  const emergencyCount = requests.filter(r => r.priority === "Emergency" && !["Fulfilled", "Cancelled"].includes(r.status)).length;

  if (!activeEventId) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <p className="text-gray-500 text-sm">Select an active event to manage resource requests.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white">Resource Requests</h1>
            <p className="text-gray-500 text-sm mt-0.5">{activeEvent?.name}</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => bulk ? exitBulk() : setBulk(true)} data-bulk-toggle
              className={`edit-only flex items-center gap-2 whitespace-nowrap px-4 py-2 font-semibold rounded-lg text-sm transition-all border ${bulk ? "bg-cyan-500/15 border-cyan-400 text-cyan-300" : "bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700"}`}>
              <ListChecks className="w-4 h-4" /> {bulk ? "Done" : "Bulk edit"}
            </button>
            <button onClick={openNew}
              className="edit-only flex items-center gap-2 whitespace-nowrap px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm transition-all">
              <Plus className="w-4 h-4" /> New Request
            </button>
          </div>
        </div>

        <Outbox event={activeEvent} stations={stations} sheet={!!me.stationName} />
        {fresh.length > 0 && !bulk && (
          <div data-new-requests className="flex flex-wrap items-center gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-400"><span className="new-dot w-2.5 h-2.5 rounded-full bg-red-500" /><b className="flex-1">{fresh.length} new {fresh.length === 1 ? "request" : "requests"}</b>
            {fresh.length > 1 && <button onClick={() => { if (confirm(`Acknowledge all ${fresh.length} new requests?`)) ack(fresh); }} className="edit-only px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-500/50 hover:bg-red-500/20">ACK all</button>}</div>)}

        {/* Bulk edit bar */}
        {bulk && (
          <div data-bulk-bar className="sticky top-2 z-30 bg-gray-900/95 backdrop-blur border border-cyan-500/40 rounded-xl p-3 flex flex-wrap items-center gap-3 shadow-lg">
            <span className="text-sm text-white font-semibold" data-bulk-count>{selected.length} selected</span>
            <button onClick={() => setMany(filtered.map(r => r.id), true)} disabled={!filtered.length} className="text-xs text-cyan-300 underline disabled:opacity-40">Select all shown ({filtered.length})</button>
            <button onClick={() => setPicked(new Set())} disabled={!picked.size} className="text-xs text-gray-300 underline disabled:opacity-40">Clear</button>
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs text-gray-500">Set status to</span>
              <select value={bulkStatus} onChange={e => setBulkStatus(e.target.value)} data-bulk-status
                className="bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-cyan-500/50">
                {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <button onClick={applyBulk} disabled={!selected.length || bulkBusy} data-bulk-apply
                className="px-4 py-1.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-xs flex items-center gap-1.5">
                {bulkBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Apply
              </button>
            </div>
            {bulkMsg && <p data-bulk-msg className={`basis-full text-xs ${bulkMsg.ok ? "text-green-400" : "text-red-400"}`}>{bulkMsg.text}</p>}
          </div>
        )}

        <NetNote col="resource_requests" event={activeEvent} />
        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Total", value: requests.length, color: "text-white" },
            { label: "Open", value: openCount, color: "text-yellow-400" },
            { label: "Emergency", value: emergencyCount, color: "text-red-400" },
            { label: "Fulfilled", value: requests.filter(r => r.status === "Fulfilled").length, color: "text-green-400" },
          ].map(({ label, value, color }) => (
            <div key={label} className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center">
              <div className={`text-2xl font-bold ${color}`}>{value}</div>
              <div className="text-xs text-gray-500 mt-1">{label}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500">Status:</span>
            {["All", "Pending", "Approved", "En Route", "Fulfilled", "Cancelled"].map(s => (
              <button key={s} onClick={() => setFilterStatus(s)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${filterStatus === s ? "bg-cyan-500 text-gray-950" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
                {s}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500">Type:</span>
            {["All", ...types].map(t => (
              <button key={t} onClick={() => setFilterType(t)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${filterType === t ? "bg-cyan-500 text-gray-950" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Sort & Station Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500">Sort:</span>
          <button onClick={() => setSortBy("chronological")}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${sortBy === "chronological" ? "bg-cyan-500 text-gray-950" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
            Chronological
          </button>
          <button onClick={() => setSortBy("station")}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${sortBy === "station" ? "bg-cyan-500 text-gray-950" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
            By Aide Station
          </button>

          <div className="hidden sm:block w-px h-4 bg-gray-700 mx-1" />

          <button
            onClick={() => setMyStationOnly(v => !v)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${myStationOnly ? "bg-amber-500 text-gray-950" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
            📍 My Aide Station
          </button>

          {myStationOnly && (
            <select
              value={stationFilter}
              onChange={e => setStationFilter(e.target.value)}
              className="bg-gray-800 border border-amber-500/40 rounded-lg px-3 py-1 text-xs text-white focus:outline-none focus:border-cyan-500/50"
            >
              <option value="">— All Stations —</option>
              {stations.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
            </select>
          )}
        </div>

        {/* List */}
        {loading ? (
          <div className="text-center py-16 text-gray-600">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-cyan-500" />
            Loading...
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-600 text-sm">No requests found.</div>
        ) : groupedByStation ? (
          <div className="space-y-6">
            {Object.entries(groupedByStation).map(([stationName, reqs]) => (
              <div key={stationName}>
                <div className="flex items-center gap-3 mb-2">
                  <div className="text-sm font-bold text-cyan-400 flex items-center gap-2">
                    <span>📍</span> {stationName}
                  </div>
                  <div className="flex-1 h-px bg-gray-800" />
                  {bulk && (() => { const all = reqs.every(r => picked.has(r.id)); return (
                    <button onClick={() => setMany(reqs.map(r => r.id), !all)} data-select-group className="text-xs text-cyan-300 underline">{all ? "Unselect group" : "Select group"}</button>
                  ); })()}
                  <span className="text-xs text-gray-600">{reqs.length} request{reqs.length !== 1 ? "s" : ""}</span>
                </div>
                <div className="space-y-2">
                  {reqs.map(req => <RequestRow key={req.id} req={req} openEdit={openEdit} deleteReq={deleteReq} updateStatus={updateStatus} showStation={false} tz={tz} bulk={bulk} selected={picked.has(req.id)} onToggle={toggle} onAck={ack} onSame={settle} twin={req.duplicate_of ? requests.find(r => r.id === req.duplicate_of) : null} />)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map(req => <RequestRow key={req.id} req={req} openEdit={openEdit} deleteReq={deleteReq} updateStatus={updateStatus} showStation={true} tz={tz} bulk={bulk} selected={picked.has(req.id)} onToggle={toggle} onAck={ack} onSame={settle} twin={req.duplicate_of ? requests.find(r => r.id === req.duplicate_of) : null} />)}
          </div>
        )}
      </div>

      {/* Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowForm(false)}>
          <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-white font-semibold">{editing ? "Edit Request" : "New Resource Request"}</h2>
              <button onClick={() => setShowForm(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="text-xs text-gray-500 mb-1 block">Item / Description *</label>
                <input value={form.item} onChange={e => setForm(p => ({...p, item: e.target.value}))}
                  placeholder="e.g. Participant down at Mile 14"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Type</label>
                <ListSelect list="request_type" aria-label="Request type" value={form.type} onChange={v => setForm(f => ({ ...f, type: v }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Priority</label>
                <select value={form.priority} onChange={e => setForm(p => ({...p, priority: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                  {["Routine", "Urgent", "Emergency"].map(p => <option key={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Quantity</label>
                <input type="number" value={form.quantity} onChange={e => setForm(p => ({...p, quantity: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Unit</label>
                <input value={form.unit} onChange={e => setForm(p => ({...p, unit: e.target.value}))}
                  placeholder="e.g. gallons, cases, people"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Station</label>
                <select value={form.station_name} onChange={e => setForm(p => ({...p, station_name: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                  <option value="">— None —</option>
                  {stations.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Requested By</label>
                <select value={form.requested_by} onChange={e => setForm(p => ({...p, requested_by: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                  <option value="">— None —</option>
                  {operators.map(o => <option key={o.id} value={o.callsign}>{o.callsign} — {o.full_name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Status</label>
                <select value={form.status} onChange={e => setForm(p => ({...p, status: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                  {["Pending", "Approved", "En Route", "Fulfilled", "Cancelled"].map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Fulfilled By</label>
                <select value={form.fulfilled_by} onChange={e => setForm(p => ({...p, fulfilled_by: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50">
                  <option value="">— None —</option>
                  {operators.map(o => <option key={o.id} value={o.callsign}>{o.callsign} — {o.full_name}</option>)}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-xs text-gray-500 mb-1 block">Notes</label>
                <textarea value={form.notes} onChange={e => setForm(p => ({...p, notes: e.target.value}))}
                  rows={2} className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50 resize-none" />
              </div>
            </div>

            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            <div className="flex gap-3 justify-end pt-2">
              <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white bg-gray-800 rounded-lg transition-all">Cancel</button>
              <button onClick={save} className="px-4 py-2 text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950 rounded-lg transition-all">
                {editing ? "Save Changes" : "Create Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}