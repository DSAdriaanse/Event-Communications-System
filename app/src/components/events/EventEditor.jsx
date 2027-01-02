import { useEffect, useState } from "react";
import { ArrowLeft, Save } from "lucide-react";
import AlertSettings from "@/components/events/AlertSettings";
import AccessTable from "@/components/events/AccessTable";
import { EVENT_STATUSES } from "@/lib/choices";
import { TIMEZONE_OPTIONS } from "@/lib/eventTime";

const card = "bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4 min-w-0";
const LEAVE = "Leave without saving your changes to this event?";

/** The page an event is set up on. `initial` is read once: give it a key for each event. */
export default function EventEditor({ initial, editing, isAdmin, backup, onSave, onClose }) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  // closing the tab, reloading or picking another page in the sidebar asks first
  useEffect(() => {
    if (!dirty) return;
    const unload = (e) => { e.preventDefault(); e.returnValue = ""; };
    const click = (e) => { if (e.target.closest?.("a[href]:not([target=_blank])") && !window.confirm(LEAVE)) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); };
  }, [dirty]);

  const cancel = () => { if (!dirty || window.confirm(LEAVE)) onClose(); };
  const save = async () => {
    setSaving(true);
    setError("");
    try { await onSave(form); }
    catch (e) { setError(e.message || "Could not save."); setSaving(false); }
  };

  const buttons = (
    <div className="flex items-center gap-3">
      <button type="button" onClick={cancel} className="px-4 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
      <button type="button" onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-gray-950 font-semibold rounded-lg text-sm">
        <Save className="w-4 h-4" /> Save
      </button>
    </div>
  );

  return (
    <div data-event-editor className="min-h-screen lg:min-h-0 lg:h-[calc(100vh-var(--bar,0px))] bg-gray-950 flex flex-col">
      <div className="flex flex-wrap items-center gap-3 px-6 py-4 border-b border-gray-800">
        <button type="button" onClick={cancel} aria-label="Back to events" className="p-1.5 -ml-1.5 text-gray-500 hover:text-white"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-[11rem]">
          <h1 className="text-2xl font-bold text-white">{editing ? "Edit Event" : "New Event"}</h1>
          {editing && <p className="text-gray-500 text-sm truncate">{initial.name}</p>}
        </div>
        {buttons}
        {error && <p role="alert" className="w-full text-sm text-red-400">{error}</p>}
      </div>
      <div className="flex-1 min-h-0 lg:overflow-y-auto p-6 lg:pb-12">
        <div className="grid gap-6 items-start xl:grid-cols-2 min-[1800px]:grid-cols-3">
          <div className={card}>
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
          </div>
          {isAdmin && (
            <div className="grid gap-6 min-w-0 min-[1800px]:contents">
              <div className={card}>
                <AccessTable event={form} onChange={(x) => setForm(f => ({ ...f, ...x }))} />
              </div>
              <div className={`${card} [&>[data-alerts]]:border-0 [&>[data-alerts]]:pt-0`}>
                {editing ? <AlertSettings eventId={editing} value={form.notify} onChange={(notify) => setForm(f => ({ ...f, notify }))} />
                  : <p className="text-sm text-gray-500">Save the event first. Then edit it to choose who is notified.</p>}
              </div>
            </div>
          )}
        </div>
        <div className="flex justify-end pt-6 lg:hidden">{buttons}</div>
      </div>
    </div>
  );
}
