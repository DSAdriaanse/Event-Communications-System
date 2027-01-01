import { useAccess } from "@/lib/mode";
import { steady } from "@/lib/steady";
import Outbox from "@/components/bibtracker/Outbox";
import { isModuleEnabled } from "@/lib/modules";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Pencil, Plus, Radio, Save, Trash2, Undo2, X } from "lucide-react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { useAuth } from "@/components/PinGate";
import { now } from "@/lib/clock";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { chime, setAlertPrefs, testAlert, useAlertPrefs } from "@/lib/ncoAlerts";
import { isNetControl, LEAD_MS, nextSlot, scheduleText, STANDARD, STEPS } from "@/lib/ncoTasks";
import { markDone, myCallsign, undoDone, useNcoTasks } from "@/lib/useNcoTasks";
import { setWho, useWhoChange } from "@/lib/who";
import { duration } from "@/lib/watch";

const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const LOOK = {
  overdue: { box: "border-red-500/60 bg-red-500/5", text: "text-red-400 font-semibold" },
  due: { box: "border-amber-500/60 bg-amber-500/5", text: "text-amber-400 font-semibold" },
  soon: { box: "border-cyan-500/40 bg-gray-900", text: "text-cyan-400 font-semibold" },
  ok: { box: "border-gray-800 bg-gray-900", text: "text-gray-300" },
};
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function TaskForm({ task, tz, onSave, onCancel }) {
  const [form, setForm] = useState(() => ({ label: task?.label || "", description: task?.description || "", every: task?.times ? "times" : String(task?.every_min || 60), from: hhmm(task?.offset_min || 0), times: task?.times ? task.times.split(",") : ["06:00", "18:00"] }));
  const [error, setError] = useState("");
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const fixed = form.every === "times", every = Number(form.every) || 0, [h, m] = form.from.split(":").map(Number);
  const times = [...new Set(form.times.filter(Boolean))].sort();
  const schedule = fixed ? { every_min: 0, offset_min: 0, times: times.join(",") } : { every_min: every, offset_min: ((h || 0) * 60 + (m || 0)) % every, times: "" };
  const valid = !fixed || times.length > 0;
  const preview = [];
  if (valid) for (let t = now().getTime(); preview.length < 3; preview.push(t)) t = nextSlot(schedule, tz, t);
  const save = async () => {
    setError("");
    const same = task && ["every_min", "offset_min", "times"].every((k) => (task[k] || "") === (schedule[k] || ""));
    try { await onSave({ label: form.label.trim(), description: form.description.trim(), ...schedule, ...(same ? {} : { since: now().toISOString(), done_slot: "", done_at: "", done_by: "" }) }); }
    catch (e) { setError(e?.message || "Could not save the task."); }
  };
  return (
    <div data-task-form className="bg-gray-900 border border-cyan-500/30 rounded-xl p-4 space-y-3">
      <input autoFocus aria-label="Task" placeholder="Task" value={form.label} maxLength={200} onChange={(e) => set("label", e.target.value)} className={`${field} w-full`} />
      <input aria-label="Description" placeholder="Description (optional)" value={form.description} maxLength={1000} onChange={(e) => set("description", e.target.value)} className={`${field} w-full`} />
      <div className="flex flex-wrap items-center gap-3 text-sm text-gray-400">
        <select aria-label="Repeats" value={form.every} onChange={(e) => set("every", e.target.value)} className={field}>
          {STEPS.map(([min, name]) => <option key={min} value={min}>Every {name}</option>)}
          <option value="times">At set times of the day</option>
        </select>
        {!fixed && <label className="flex items-center gap-2">counted from <input type="time" aria-label="Counted from" value={form.from} onChange={(e) => set("from", e.target.value)} className={field} /></label>}
        {fixed && form.times.map((x, i) => (
          <span key={i} className="flex items-center gap-1"><input type="time" aria-label={`Time ${i + 1}`} value={x} onChange={(e) => set("times", form.times.map((y, k) => (k === i ? e.target.value : y)))} className={field} />
            {form.times.length > 1 && <button type="button" title="Remove this time" onClick={() => set("times", form.times.filter((_, k) => k !== i))} className="p-1 text-gray-500 hover:text-white"><X className="w-3.5 h-3.5" /></button>}</span>))}
        {fixed && form.times.length < 24 && <button type="button" onClick={() => set("times", [...form.times, ""])} className="text-xs text-cyan-400 hover:underline">Add a time</button>}
      </div>
      {valid && <p data-preview className="text-xs text-gray-500">Next: {preview.map((t) => formatEventTime(new Date(t).toISOString(), tz, false)).join(", ")}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button onClick={save} disabled={!form.label.trim() || !valid} className="flex items-center gap-1.5 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold text-sm rounded-lg"><Save className="w-3.5 h-3.5" /> Save task</button>
        <button onClick={onCancel} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
      </div>
    </div>
  );
}

export default function NetControl() {
  const { activeEvent, activeEventId } = useEvent();
  const { isAdmin } = useAuth(), { canEdit, mode: as } = useAccess();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const { tasks, assignments, operators, t } = useNcoTasks(activeEvent);
  const { mode, sound } = useAlertPrefs();
  const [messages, setMessages] = useState([]);
  const [editing, setEditing] = useState(null);        // task id or "new"
  const [doing, setDoing] = useState(null);            // the task whose "done" is asking for a note
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [callsign, setCallsign] = useState(myCallsign);
  useWhoChange((w) => setCallsign(w.callsign));

  useEffect(() => {
    if (!activeEventId) return;
    let gone = false;
    const load = () => db.eventLogs.filter({ event_id: activeEventId, type: "communication", acknowledged: false }).then((x) => { if (!gone) setMessages(x); }).catch(() => {});
    setMessages([]);
    load();
    const refresh = steady(load), off = db.eventLogs.subscribe(refresh);
    return () => { gone = true; refresh.stop(); off(); };
  }, [activeEventId]);

  if (!activeEventId || !activeEvent) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center text-gray-500"><Radio className="w-12 h-12 mx-auto mb-3 opacity-30" /><p className="text-sm">Select an active event to begin.</p></div>
      </div>
    );
  }

  const iso = (ms) => new Date(ms).toISOString(), day = (ms) => formatEventDate(iso(ms), tz);
  const time = (ms) => (day(ms) === day(t) ? formatEventTime : formatEventDateTime)(iso(ms), tz, false);
  const act = async (fn) => { setError(""); setBusy(true); try { await fn(); return true; } catch (e) { setError(`Not saved. ${e?.message || ""}`); return false; } finally { setBusy(false); } };
  const confirmDone = async () => {
    const ok = await act(async () => { if (!(await markDone(doing, activeEvent, note))) setError(`"${doing.label}" was already done by somebody else.`); });
    if (ok) setDoing(null);
  };
  const remove = (x) => { if (confirm(`Delete the task "${x.label}" from this event?`)) act(() => db.ncoTasks.delete(x.id)); };
  const addStandard = () => act(async () => { for (const x of STANDARD) await db.ncoTasks.create({ ...x, event_id: activeEventId, since: iso(t) }); });
  const unackedMsgs = messages.filter((m) => m.priority === "Emergency" || m.priority === "Priority");
// why no card would appear on this device, the first thing to fix first
  const blocked = mode === "off" ? "No alerts: they are switched off on this device."
    : activeEvent.status !== "Active" ? `No alerts: this event is "${activeEvent.status || "Planning"}". Set it to Active on the Events page.`
    : !isModuleEnabled(activeEvent, "NetControl") ? "No alerts: the NCO Task Assistant is switched off for this event."
    : mode === "auto" && as !== "nco" && !isAdmin && !isNetControl(callsign, activeEvent, assignments, t, operators) ? `No alerts: ${callsign.trim() ? `${callsign.trim()} is not net control right now` : "you are not net control"}. Set the mode in the sidebar to Net Control. Without that, net control is the event's NCS callsign, or the role Net Control Operator, on the operator or on an assignment during its times.`
    : !tasks?.length ? "No alerts: this event has no tasks yet." : "";

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      {doing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div role="dialog" aria-label="Task done" className="bg-gray-900 border border-cyan-500/30 rounded-2xl p-6 w-full max-w-md space-y-4">
            <div className="flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-400" /><h3 className="text-white font-semibold">{doing.label}</h3></div>
            <textarea autoFocus aria-label="Note" rows={3} placeholder="Note for the log (optional)" value={note} onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!busy) confirmDone(); } }} className={`${field} w-full resize-none`} />
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex gap-2">
              <button onClick={confirmDone} disabled={busy} className="flex-1 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-gray-950 font-semibold rounded-lg text-sm">Done</button>
              <button onClick={() => setDoing(null)} className="px-4 py-2 text-gray-400 hover:text-white text-sm">Cancel</button>
            </div>
          </div>
        </div>
      )}
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[13rem]"><h1 className="text-2xl font-bold text-white">NCO Task Assistant</h1><p className="text-gray-500 text-sm mt-1">{activeEvent.name} · NCS: {activeEvent.net_control_callsign || "not set"}</p></div>
          {canEdit && editing !== "new" && <button onClick={() => setEditing("new")} className="flex items-center gap-2 whitespace-nowrap px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm"><Plus className="w-4 h-4" /> Add task</button>}
        </div>

        <Outbox event={activeEvent} />
        <div data-alert-settings className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-gray-400">
          <label className="flex items-center gap-2">Your callsign <input aria-label="Your callsign" value={callsign} maxLength={40} onChange={(e) => { const v = e.target.value.toUpperCase(); setCallsign(v); setWho({ callsign: v }); }} className={`${field} w-28`} /></label>
          <label className="flex items-center gap-2">Alerts on this device <select aria-label="Alerts on this device" value={mode} onChange={(e) => setAlertPrefs({ mode: e.target.value })} className={field}><option value="auto">Automatic</option><option value="on">Always</option><option value="off">Never</option></select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={sound} onChange={(e) => { setAlertPrefs({ sound: e.target.checked }); if (e.target.checked) chime(); }} className="accent-cyan-500" /> Sound</label>
          <button type="button" onClick={testAlert} className="px-3 py-2 rounded-lg text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200">Test alert</button>
          <p data-alerting className={`text-xs w-full ${blocked ? "text-amber-400" : "text-emerald-400"}`}>{blocked || `Alerts are on. Next: ${tasks[0].label}, ${tasks[0].state.level === "ok" ? `card at ${time(tasks[0].state.due - LEAD_MS)}` : "now"}.`}</p>
        </div>

        {error && !doing && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>}
        {editing === "new" && <TaskForm tz={tz} onCancel={() => setEditing(null)} onSave={async (x) => { await db.ncoTasks.create({ ...x, event_id: activeEventId }); setEditing(null); }} />}

        {tasks && tasks.length === 0 && editing !== "new" && (
          <div className="py-12 text-center text-gray-500 text-sm space-y-3"><p>No tasks in this event yet.</p>
            {canEdit && <button onClick={addStandard} disabled={busy} className="px-4 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-200 font-semibold rounded-lg text-sm">{busy ? "Adding…" : `Add the ${STANDARD.length} standard tasks`}</button>}</div>
        )}
        <div className="space-y-2">
          {(tasks || []).map((x) => {
            if (editing === x.id) return <TaskForm key={x.id} task={x} tz={tz} onCancel={() => setEditing(null)} onSave={async (v) => { await db.ncoTasks.update(x.id, v); setEditing(null); }} />;
            const { level, due, late } = x.state, look = LOOK[level];
            return (
              <div key={x.id} data-task={x.label} data-level={level} className={`border rounded-xl px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_11rem_auto] gap-x-4 gap-y-2 items-start ${look.box}`}>
                <div className="min-w-0"><p className="text-sm font-semibold text-white">{x.label}</p>{x.description && <p className="text-xs text-gray-500">{x.description}</p>}<p className="text-xs text-gray-400 mt-1">{scheduleText(x)}</p></div>
                <div className="text-xs row-start-2 sm:row-start-1 sm:col-start-2">
                  <p className={`text-sm ${look.text}`}>{time(due)}{level === "overdue" ? `, ${duration(late)} overdue` : level === "due" ? ", due now" : level === "soon" ? `, in ${Math.max(1, Math.ceil(-late / 60000))} min` : ""}</p>
                  {x.done_at && <p className="text-gray-500">Done {time(Date.parse(x.done_at))}{x.done_by ? ` by ${x.done_by}` : ""}</p>}
                </div>
                <div className="flex items-center gap-1 justify-self-end">
                  {x.done_at && <button onClick={() => act(() => undoDone(x, activeEvent))} title="Not done after all" className="edit-only p-2 text-gray-600 hover:text-gray-300"><Undo2 className="w-3.5 h-3.5" /></button>}
                  {canEdit && <button onClick={() => setEditing(x.id)} title="Edit task" className="p-2 text-gray-600 hover:text-gray-300"><Pencil className="w-3.5 h-3.5" /></button>}
                  {canEdit && <button onClick={() => remove(x)} title="Delete task" className="p-2 text-gray-600 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>}
                  <button onClick={() => { setNote(""); setError(""); setDoing(x); }} className={`edit-only ml-1 px-3 py-2 rounded-lg text-xs font-semibold ${level === "ok" ? "bg-gray-800 hover:bg-gray-700 text-gray-300" : "bg-cyan-500 hover:bg-cyan-400 text-gray-950"}`}>Done</button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Unacked messages alert */}
        {unackedMsgs.length > 0 && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4">
            <h2 className="text-sm font-semibold text-red-400 mb-3 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Unacknowledged Priority / Emergency Traffic ({unackedMsgs.length})
            </h2>
            <div className="space-y-2">
              {unackedMsgs.map(m => (
                <div key={m.id} className="flex items-start gap-3 text-xs bg-gray-900 rounded-lg p-3 border border-gray-800">
                  <span className={`flex-shrink-0 font-bold px-2 py-0.5 rounded ${m.priority === "Emergency" ? "bg-red-500/20 text-red-400" : "bg-amber-500/20 text-amber-400"}`}>{m.priority}</span>
                  <div>
                    <div className="text-gray-400"><strong className="text-white">{m.from_callsign}</strong>{m.from_station ? ` / ${m.from_station}` : ""} → {m.to_station}</div>
                    <div className="text-gray-300 mt-0.5">{m.content}</div>
                  </div>
                  <div className="ml-auto text-gray-600 whitespace-nowrap">{formatEventTime(m.created_date, tz, false)}</div>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
