import { useState } from "react";
import { db } from "@/api/ecs";
import { readParticipants } from "@/lib/csv";
import { X, Upload, AlertCircle } from "lucide-react";

export default function BibImportModal({ eventId, races = [], onClose, onImported }) {
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState([]);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState(null);

  const [raceId, setRaceId] = useState(races.length === 1 ? races[0].id : "");
  const hasRaceColumn = preview.some(r => r.race_id);

  const handleTextChange = (text) => {
    setCsvText(text);
    const { rows, errors } = readParticipants(text, races);
    setPreview(errors.length ? [] : rows);
    setError(errors.length > 4 ? `${errors.slice(0, 4).join(" ")} And ${errors.length - 4} more.` : errors.join(" "));
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => handleTextChange(ev.target.result);
    reader.readAsText(file);
  };

  const doImport = async () => {
    setImporting(true);
    let created = 0, updated = 0;
    try {
      const existing = await db.participants.filter({ event_id: eventId });
      const existingMap = new Map(existing.map(p => [p.bib_number, p]));
      for (const row of preview) {
        const match = existingMap.get(row.bib_number);
        const race = row.race_id || raceId;
        const data = { runner_name: row.runner_name, ...(race ? { race_id: race } : {}) };
        if (match) { await db.participants.update(match.id, data); updated++; }
        else { await db.participants.create({ ...data, event_id: eventId, bib_number: row.bib_number, status: "Active" }); created++; }
      }
      setDone({ created, updated });
    } catch (e) {
      setError(`Stopped after ${created + updated} of ${preview.length}: ${e?.message || "the server did not answer"}. Import again to finish; nothing is added twice.`);
    }
    setImporting(false);
    onImported();
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <h2 className="text-lg font-semibold text-white">Import Participants (CSV)</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <p className="text-xs text-gray-400">CSV must contain a <code className="bg-gray-800 px-1 rounded">bib</code> column and a <code className="bg-gray-800 px-1 rounded">name</code> column (or first and last name).{races.length > 0 && <> A <code className="bg-gray-800 px-1 rounded">race</code> column with the race's name or label puts each bib in its race.</>} Other columns are ignored.</p>

          <div className="flex gap-3">
            <label className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-xs text-gray-300 cursor-pointer transition-all">
              <Upload className="w-3.5 h-3.5" /> Choose File
              <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
            </label>
            <span className="text-xs text-gray-600 self-center">or paste below</span>
          </div>

          <textarea
            value={csvText}
            onChange={e => handleTextChange(e.target.value)}
            placeholder={"bib,name\n1,Jane Doe\n2,John Smith"}
            rows={5}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none resize-none"
          />

          {races.length > 0 && !done && (
            <label className="flex items-center gap-2 text-xs text-gray-400">
              {hasRaceColumn ? "Bibs without a race in the file go to" : "Put these bibs in"}
              <select aria-label="Race for this import" value={raceId} onChange={e => setRaceId(e.target.value)} className="bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none">
                <option value="">— No race —</option>
                {races.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          )}

          {error && (
            <div className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {error}
            </div>
          )}

          {preview.length > 0 && !done && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
              {preview.length} participants ready to import. First few: {preview.slice(0, 3).map(r => `#${r.bib_number} ${r.runner_name}`).join(", ")}{preview.length > 3 ? "..." : ""}
            </div>
          )}

          {done && (
            <div className="text-xs text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 rounded-lg px-3 py-2">
              Import complete: {done.created} added, {done.updated} updated.
            </div>
          )}
        </div>
        <div className="px-6 py-4 border-t border-gray-800 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-400 hover:text-white">Close</button>
          {!done && (
            <button onClick={doImport} disabled={preview.length === 0 || importing}
              className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm">
              {importing ? "Importing..." : `Import ${preview.length} Participants`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}