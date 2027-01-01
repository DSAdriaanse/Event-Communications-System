import { useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { everythingReport } from "@/api/ecs";
import EventFile from "@/components/events/EventFile";
import { useEvent } from "@/components/EventContext";

/** Data Export: the event for people to read, and the event as a file. The ICS forms are on Paper Forms. */
export default function EventReport() {
  const { activeEvent } = useEvent();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const open = async () => {
    const w = window.open("", "_blank");               // at once: a browser refuses one that opens later
    if (!w) { setError("The browser blocked the new tab. Allow pop-ups for this site and try again."); return; }
    w.document.write("<p style=\"font:14px Arial\">Making the report...</p>");
    setBusy(true); setError("");
    try { const html = await everythingReport(activeEvent.id); w.document.open(); w.document.write(html); w.document.close(); } catch (e) { w.close(); setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-2xl mx-auto space-y-5">
        <div><h1 className="text-2xl font-bold text-white">Data Export</h1><p className="text-gray-500 text-sm mt-1">{activeEvent ? activeEvent.name : "No event selected"}</p></div>
        {activeEvent && <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
          <h2 className="text-white font-semibold">Report with everything</h2>
          <p className="text-sm text-gray-400">All that ECS has on this event, to read or to print: plans, people, log, requests, bulletins, every bib with its entries, and what was changed. For a large race this is hundreds of pages.</p>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <button type="button" onClick={open} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} {busy ? "Making the report" : "Open report"}</button>
        </section>}
        <EventFile />
      </div>
    </div>
  );
}
