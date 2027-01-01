import { useRef, useState } from "react";
import { Download, Loader2, Upload } from "lucide-react";
import { exportEvent, importEvent } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { useAuth } from "@/components/PinGate";
import { formatEventDateTime } from "@/lib/eventTime";
import { countsOf, isEdited, readFile } from "@/lib/transfer";

const card = "bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3";
const main = "flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm";
const NAMES = { participants: "bibs", participant_status_updates: "bib entries", event_logs: "log entries", resource_requests: "requests", aide_stations: "positions", operators: "operators", assignments: "assignments", frequencies: "frequencies", races: "races", bulletins: "bulletins", event_overlays: "map overlays", nco_tasks: "NCO tasks", event_documents: "documents" };
const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0).toLocaleString("en-US");

/** The whole event as a file, to keep, to move to another server, to copy or to edit, and such a file back in. */
export default function EventFile() {
  const { activeEvent, events, selectEvent, loadEvents } = useEvent(), { isAdmin } = useAuth();
  const [busy, setBusy] = useState("");              // how far it is
  const [error, setError] = useState(""), [done, setDone] = useState("");
  const [file, setFile] = useState(null), [way, setWay] = useState("new"), [name, setName] = useState("");
  const input = useRef(null);
  const run = async (fn) => { setError(""); setDone(""); setBusy("Starting"); try { await fn(); } catch (e) { setError(e.message); } setBusy(""); };

  const save = () => run(async () => {
    const f = await exportEvent(activeEvent.id, setBusy), a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(f, null, 1)], { type: "application/json" }));
    a.download = `ECS ${activeEvent.name.replace(/[^\p{L}\p{N} ._-]/gu, "")} ${f.exported_at.slice(0, 10)}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setDone(`Saved: the event and ${total(countsOf(f))} records.`);
  });
  const choose = async (x) => {
    setError(""); setDone(""); setFile(null);
    if (!x) return;
    const r = readFile(await x.text());
    if (r.error) { setError(r.error); return; }
    setFile(r.file); setWay("new"); setName(events.some((e) => e.name === r.file.event.name) ? `${r.file.event.name} (Copy)` : r.file.event.name);
  };
  const bring = () => {
    const replace = way === "replace" ? activeEvent.id : "";
    if (replace && prompt(`Everything in "${activeEvent.name}" is deleted, and what is in the file takes its place. This cannot be undone.\n\nType the event's name to go on:`)?.trim() !== activeEvent.name.trim()) return;
    run(async () => {
      const r = await importEvent(file, { replace, name: replace ? "" : name.trim() }, setBusy);
      setFile(null);
      if (replace) { alert(`Imported: ${total(r.counts)} records. ECS loads again now. Do the same on other devices that are in this event.`); window.location.reload(); return; }
      await loadEvents(); selectEvent(r.eventId);
      setDone(`Imported as "${name.trim()}": ${total(r.counts)} records. It is the active event on this device now.`);
    });
  };
  const counts = file && countsOf(file);
  return (
    <div data-event-file className="space-y-5">
      {error && <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 break-words">{error}</p>}
      {done && <p role="status" className="text-sm text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">{done}</p>}
      {activeEvent && <section className={card}>
        <h2 className="text-white font-semibold">Export the event</h2>
        <p className="text-sm text-gray-400">Everything in <b className="text-gray-200">{activeEvent.name}</b> as one file, to keep, to move to another ECS, to copy or to edit. It holds names, phone numbers and the event&apos;s PIN, so keep it as you would those.</p>
        <button type="button" onClick={save} disabled={!!busy} className={main}>{busy && !file ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {busy && !file ? `Exporting: ${busy}` : "Save event file"}</button>
      </section>}
      <section className={card}>
        <h2 className="text-white font-semibold">Import an event</h2>
        {!isAdmin ? <p className="text-sm text-gray-400">Sign in with the admin PIN to import an event file.</p> : <>
          <p className="text-sm text-gray-400">An event file of ECS, from here or from another server. All of it is imported or, when something in it is wrong, nothing.</p>
          <input ref={input} type="file" accept=".json,application/json" aria-label="Event file" className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" onClick={() => input.current?.click()} disabled={!!busy} className="flex items-center gap-2 px-4 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-40 border border-gray-700 text-gray-200 font-semibold rounded-lg text-sm"><Upload className="w-4 h-4" /> Choose event file</button>
          {file && <div data-chosen className="border-t border-gray-800 pt-3 space-y-3 text-sm text-gray-300">
            <p><b className="text-white">{file.event.name}</b>{file.exported_at && `, exported ${formatEventDateTime(file.exported_at, file.event.timezone)}`}{isEdited(file) && <span className="text-amber-400">, changed since</span>}<span className="block text-xs text-gray-500">{Object.keys(NAMES).filter((c) => counts[c]).map((c) => `${counts[c].toLocaleString("en-US")} ${NAMES[c]}`).join(", ") || "No records yet"}</span></p>
            <label className="flex items-start gap-2"><input type="radio" name="way" checked={way === "new"} onChange={() => setWay("new")} className="mt-1 accent-cyan-500" /><span className="flex-1">As a new event, named<input aria-label="Name of the new event" value={name} onChange={(e) => setName(e.target.value)} onFocus={() => setWay("new")} className="mt-1 block w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" /></span></label>
            {activeEvent && <label className="flex items-start gap-2"><input type="radio" name="way" checked={way === "replace"} onChange={() => setWay("replace")} className="mt-1 accent-cyan-500" /><span>In place of everything in <b className="text-white">{activeEvent.name}</b><span className="block text-xs text-gray-500">For an edited file. The event keeps its PIN, and who is signed in stays signed in. What was entered after the export is lost.</span></span></label>}
            <button type="button" onClick={bring} disabled={!!busy || (way === "new" && !name.trim())} className={main}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} {busy ? `Importing: ${busy}` : "Import"}</button>
          </div>}
        </>}
      </section>
    </div>
  );
}
