import { useOffline } from "@/api/live";
import RaceTag from "@/components/RaceTag";
import { useState } from "react";
import { db } from "@/api/ecs";
import { FLAG_TEXT, typeLabel, tracksInOut } from "@/lib/sightings";
import { visitNumbers } from "@/lib/course";
import { X, Edit2, LogIn, LogOut, Save, Trash2, MapPin, XCircle, CheckCircle, Clock, AlertTriangle } from "lucide-react";
import { formatEventDateTime, formatEventTime, fromEventLocalInput, toEventLocalInput } from "@/lib/eventTime";

const STATUS_STYLE = {
  Active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  DNS: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  DNF: "bg-red-500/10 text-red-400 border-red-500/20",
  Completed: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  Withdrawn: "bg-gray-500/10 text-gray-400 border-gray-500/20",
};

const UPDATE_ICON = {
  In: <LogIn className="w-3.5 h-3.5 text-emerald-400" />,
  Out: <LogOut className="w-3.5 h-3.5 text-blue-400" />,
  Seen: <MapPin className="w-3.5 h-3.5 text-emerald-400" />,
  DNS: <XCircle className="w-3.5 h-3.5 text-amber-400" />,
  DNF: <XCircle className="w-3.5 h-3.5 text-red-400" />,
  Completed: <CheckCircle className="w-3.5 h-3.5 text-cyan-400" />,
  Comment: <Clock className="w-3.5 h-3.5 text-gray-400" />,
  Withdrawn: <XCircle className="w-3.5 h-3.5 text-gray-400" />,
};

export default function BibParticipantDetail({ participant, event, updates, stations = [], stops = [], races = [], onClose, onRefresh, onDelete, tz = "America/Phoenix" }) {
  const offline = useOffline();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ bib_number: participant.bib_number, runner_name: participant.runner_name, notes: participant.notes || "", race_id: participant.race_id || "" });
  const [editingUpdate, setEditingUpdate] = useState(null);
  const [editUpdateForm, setEditUpdateForm] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [error, setError] = useState("");
  const course = stops.filter(s => s.race_id === participant.race_id);
  const visits = visitNumbers(course);
  const visitText = (id) => {
    const i = course.findIndex(s => s.id === id);
    return i < 0 ? "" : `${visits[i].visits > 1 ? `visit ${visits[i].visit} of ${visits[i].visits}, ` : ""}mile ${course[i].mile}`;
  };
  const types = [...(tracksInOut(event) || updates.some(u => ["In", "Out"].includes(u.update_type)) ? ["In", "Out"] : []), "Seen", "DNS", "DNF", "Completed", "Comment", "Withdrawn"];

  const sorted = [...updates].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const saveParticipant = async () => {
    try { await db.participants.update(participant.id, form); } catch (e) { setError(e?.response?.message || "Could not save the bib."); return; }
    setError("");
    setEditing(false);
    onRefresh();
  };

  const deleteUpdate = async (upd) => {
    if (!confirm("Delete this history entry?")) return;
    await db.participantStatusUpdates.delete(upd.id);
    onRefresh();
  };

  const startEditUpdate = (upd) => {
    setEditingUpdate(upd.id);
    setEditUpdateForm({ comment: upd.comment || "", aide_station_id: upd.aide_station_id || "", update_type: upd.update_type, time: toEventLocalInput(upd.timestamp, tz), stop_id: upd.stop_fixed ? upd.stop_id : "" });
  };

  const saveUpdate = async (upd) => {
    const f = editUpdateForm, data = { comment: f.comment, update_type: f.update_type };
    if (f.aide_station_id !== (upd.aide_station_id || "")) Object.assign(data, { aide_station_id: f.aide_station_id, aide_station_name: stations.find(s => s.id === f.aide_station_id)?.name || "" });
    if (f.time && f.time !== toEventLocalInput(upd.timestamp, tz)) data.timestamp = fromEventLocalInput(f.time, tz);
    if (f.stop_id !== (upd.stop_fixed ? upd.stop_id : "")) Object.assign(data, { stop_id: f.stop_id, stop_fixed: !!f.stop_id });
    try { await db.participantStatusUpdates.update(upd.id, data); } catch (e) { setError(e?.response?.message || "Could not save the entry."); return; }
    setError("");
    setEditingUpdate(null);
    onRefresh();
  };

  return (
    // Full-screen modal overlay
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-gray-800">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="text-cyan-400 font-mono font-bold text-2xl">#{participant.bib_number}</span>
            <RaceTag race={races.find(r => r.id === participant.race_id)} races={races} />
            <span className={`px-2.5 py-0.5 rounded-full text-sm border ${STATUS_STYLE[participant.status] || ""}`}>{participant.status}</span>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {!confirmDelete ? (
              <button
                onClick={() => setConfirmDelete(true)}
                className="edit-only flex items-center gap-1.5 whitespace-nowrap px-2 sm:px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 rounded-lg transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Bib
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-red-900/30 border border-red-500/30 rounded-lg px-3 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                <span className="text-xs text-red-300">Are you sure?</span>
                <button onClick={onDelete} className="px-2 py-0.5 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded">Yes, delete</button>
                <button onClick={() => setConfirmDelete(false)} className="text-xs text-gray-400 hover:text-white">Cancel</button>
              </div>
            )}
            <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors ml-1">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Participant info */}
          <div className="px-6 py-4 border-b border-gray-800">
            {editing ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500">Bib #</label>
                    <input value={form.bib_number} onChange={e => setForm(f => ({ ...f, bib_number: e.target.value }))}
                      className="w-full mt-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Name</label>
                    <input value={form.runner_name} onChange={e => setForm(f => ({ ...f, runner_name: e.target.value }))}
                      className="w-full mt-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
                  </div>
                </div>
                {races.length > 0 && (
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Race</label>
              <select aria-label="Race" value={form.race_id || ""} onChange={e => setForm(f => ({ ...f, race_id: e.target.value }))}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none">
                <option value="">— No race —</option>
                      {races.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          )}
                <div>
                  <label className="text-xs text-gray-500">Notes</label>
                  <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                    className="w-full mt-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none resize-none" />
                </div>
                <div className="flex gap-2">
                  <button onClick={saveParticipant} className="flex items-center gap-1.5 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-sm">
                    <Save className="w-3.5 h-3.5" /> Save
                  </button>
                  <button onClick={() => setEditing(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-white font-semibold text-lg">{participant.runner_name}</p>
                  {participant.current_location_name && (
                    <p className="text-sm text-gray-400 mt-1">
                      <MapPin className="inline w-3.5 h-3.5 mr-1.5 align-[-2px]" />{{ In: "In at", Out: "Left" }[participant.last_sighting_type] || "Last seen at"} <span className="text-gray-300 font-medium">{participant.current_location_name}</span>{course.find(s => s.id === participant.current_stop_id)?.station_id === participant.current_location_station_id && visitText(participant.current_stop_id) && <span className="text-gray-500"> · {visitText(participant.current_stop_id)}</span>}
                    </p>
                  )}
                  {participant.last_update_date && (
                    <p className="text-xs text-gray-600 mt-1">
                      Updated: {formatEventDateTime(participant.last_update_date, tz)}
                    </p>
                  )}
                  {participant.notes && (
                    <p className="text-sm text-amber-300/80 mt-2 italic bg-amber-500/5 border border-amber-500/10 rounded-lg px-3 py-1.5">{participant.notes}</p>
                  )}
                </div>
                <button
                  onClick={() => { setEditing(true); setForm({ bib_number: participant.bib_number, runner_name: participant.runner_name, notes: participant.notes || "", race_id: participant.race_id || "" }); }}
                  className="edit-only flex items-center gap-1.5 px-3 py-1.5 text-xs text-gray-400 hover:text-cyan-400 hover:bg-gray-800 rounded-lg transition-all flex-shrink-0"
                >
                  <Edit2 className="w-3.5 h-3.5" /> Edit
                </button>
              </div>
            )}
          </div>

          {/* History */}
          <div className="px-6 py-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">History{offline && !updates.length ? "" : ` (${updates.length})`}</p>
            {error && <p role="alert" className="text-sm text-red-400 mb-3">{error}</p>}
            {sorted.length === 0 ? (
              <p className="text-sm text-gray-600 italic">{offline ? "The history needs a connection." : "No updates recorded."}</p>
            ) : (
              <div className="space-y-2">
                {sorted.map(upd => (
                  <div key={upd.id} className="bg-gray-800 rounded-lg px-4 py-3 text-sm">
                    {editingUpdate === upd.id ? (
                      <div className="space-y-2">
                        <select value={editUpdateForm.update_type} onChange={e => setEditUpdateForm(f => ({ ...f, update_type: e.target.value }))}
                          className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-sm text-white focus:outline-none">
                          {types.map(v => <option key={v} value={v}>{typeLabel(v)}</option>)}
                        </select>
                        <select aria-label="Station" value={editUpdateForm.aide_station_id} onChange={e => setEditUpdateForm(f => ({ ...f, aide_station_id: e.target.value, stop_id: "" }))}
                          className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-sm text-white focus:outline-none">
                          <option value="">{!upd.aide_station_id && upd.aide_station_name ? `${upd.aide_station_name} (deleted)` : "— No station —"}</option>
                          {stations.map(s => <option key={s.id} value={s.id}>{s.station_id ? `${s.station_id} – ` : ""}{s.name}</option>)}
                        </select>
                        <input type="datetime-local" aria-label="Time of this entry" value={editUpdateForm.time} onChange={e => setEditUpdateForm(f => ({ ...f, time: e.target.value }))}
                          className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-sm text-white focus:outline-none" />
                        {(course.filter(s => s.station_id === editUpdateForm.aide_station_id).length > (upd.flag ? 0 : 1) || editUpdateForm.stop_id) && (
                          <select aria-label="Visit" value={editUpdateForm.stop_id} onChange={e => setEditUpdateForm(f => ({ ...f, stop_id: e.target.value }))}
                            className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-sm text-white focus:outline-none">
                            <option value="">Work out the visit</option>
                            {course.filter(s => s.station_id === editUpdateForm.aide_station_id).map(s => <option key={s.id} value={s.id}>{visitText(s.id)}</option>)}
                          </select>
                        )}
                        <input value={editUpdateForm.comment} onChange={e => setEditUpdateForm(f => ({ ...f, comment: e.target.value }))}
                          placeholder="Comment"
                          className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-sm text-white focus:outline-none" />
                        <div className="flex gap-2">
                          <button onClick={() => saveUpdate(upd)} className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded text-xs">Save</button>
                          <button onClick={() => setEditingUpdate(null)} className="text-gray-400 hover:text-white text-xs">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="mt-0.5 flex-shrink-0">{UPDATE_ICON[upd.update_type] || UPDATE_ICON["Comment"]}</span>
                          <div className="min-w-0">
                            <span className="font-semibold text-white">{upd.update_type === "Check" ? `Check: ${upd.check_status}` : typeLabel(upd.update_type)}</span>
                            {upd.check_until && <span className="text-gray-400"> until {formatEventTime(upd.check_until, tz, false)}</span>}
                            {upd.mile > 0 && <span className="text-gray-400"> near mile {upd.mile}</span>}
                            {upd.aide_station_name && <span className="text-gray-400"> @ {upd.aide_station_name}</span>}
                            {visitText(upd.stop_id) && <span className="text-gray-500 text-xs"> · {visitText(upd.stop_id)}{upd.stop_fixed ? " (set by hand)" : ""}</span>}
                            {FLAG_TEXT[upd.flag] && <p className="text-amber-400 text-xs mt-0.5">⚠ {FLAG_TEXT[upd.flag]}</p>}
                            {upd.comment && <p className="text-gray-400 mt-0.5 italic text-sm">{upd.comment}</p>}
                            <p className="text-gray-600 text-xs mt-0.5">{formatEventDateTime(upd.timestamp, tz)}{upd.recorded_by ? ` · ${upd.recorded_by}` : ""}</p>
                          </div>
                        </div>
                        <div className="flex gap-1.5 flex-shrink-0">
                          {upd.update_type !== "Check" && <button onClick={() => startEditUpdate(upd)} className="edit-only p-1 text-gray-600 hover:text-cyan-400 transition-colors"><Edit2 className="w-3.5 h-3.5" /></button>}
                          <button onClick={() => deleteUpdate(upd)} className="edit-only p-1 text-gray-600 hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}