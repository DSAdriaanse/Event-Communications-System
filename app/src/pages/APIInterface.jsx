import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { fetchReportKey } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { ICS } from "@/lib/icsForms";

/** An address to copy or to open. */
export function Address({ label, url, open = true }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // the clipboard needs https; without it the address can still be selected
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt("Copy this address:", url); }
  };
  const icon = "flex-shrink-0 p-1.5 rounded-md text-gray-500 hover:text-cyan-400 hover:bg-gray-800";
  return (
    <div className="flex items-center gap-1 bg-gray-950 border border-gray-800 rounded-lg pl-3 pr-1 py-1">
      <code data-address className="flex-1 min-w-0 truncate text-xs text-gray-400" title={url}>{url}</code>
      <button type="button" onClick={copy} aria-label={`Copy the address of ${label}`} title="Copy" className={icon}>{copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}</button>
      {open && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label}`} title="Open" className={icon}><ExternalLink className="w-4 h-4" /></a>}
    </div>
  );
}

/** Addresses for other programs: the forms of Paper Forms as web pages. */
export default function APIInterface() {
  const { activeEvent } = useEvent(), eventId = activeEvent?.id;
  const [key, setKey] = useState(""), [error, setError] = useState("");
  useEffect(() => {
    setKey(""); setError("");
    if (!eventId) return;
    let gone = false;
    fetchReportKey(eventId).then((k) => { if (!gone) setKey(k); }).catch(() => { if (!gone) setError("Could not load the addresses. Check the connection and open this page again."); });
    return () => { gone = true; };
  }, [eventId]);
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div><h1 className="text-2xl font-bold text-white">API Interface</h1><p className="text-gray-500 text-sm mt-1">{activeEvent ? activeEvent.name : "Select an event first."}</p></div>
        {activeEvent && <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
          <h2 className="text-white font-semibold">Reports</h2>
          <p className="text-sm text-gray-400">The ICS forms of Paper Forms as web pages, made at the moment that somebody opens them. An address works without signing in, so share it only with people who may see the event. A new event PIN makes new addresses.</p>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          {key && ICS.map((f) => <div key={f.id} data-report={f.id} className="space-y-1"><p className="text-sm text-gray-200">{f.name}</p><Address label={f.name} url={`${window.location.origin}/api/functions/generatePrintableReport?eventId=${eventId}&reportType=${f.id}&key=${key}`} /></div>)}
        </section>}
      </div>
    </div>
  );
}
