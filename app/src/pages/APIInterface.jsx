import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { aiKey, fetchReportKey } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { useAuth } from "@/components/PinGate";
import { ICS } from "@/lib/icsForms";

/** An address to copy or to open. */
function Address({ label, url, open = true }) {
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

const LOCAL = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/;

/** The address with which Claude, ChatGPT and others read this event (server: lib/mcp.js). */
function AiConnector({ eventId, name }) {
  const { isAdmin } = useAuth(), [key, setKey] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!isAdmin) return;
    let gone = false;
    aiKey(eventId).then((k) => { if (!gone) setKey(k); }).catch((e) => { if (!gone) setError(e.message); });
    return () => { gone = true; };
  }, [eventId, isAdmin]);
  const turn = async (on) => {
    if (!confirm(on ? `Make an address with which an AI service can read everything in "${name}"? That includes names, phone numbers and e-mail addresses. Whoever has the address can read it too.${key ? "\n\nThe address that you have now stops working." : ""}` : "Turn the AI connector off? The address stops working at once.")) return;
    setBusy(true); setError("");
    try { setKey(await aiKey(eventId, on)); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const button = "px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40";
  return (
    <section data-ai className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
      <h2 className="text-white font-semibold">AI connector (MCP)</h2>
      <p className="text-sm text-gray-400">Lets Claude, ChatGPT and other AI assistants answer questions about this event, such as who was last seen where or which requests are open. They can read everything in it except the PIN, and change nothing.</p>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {!isAdmin ? <p className="text-sm text-gray-400">An admin can turn it on here.</p> : key === null ? null : key ? <>
        <Address label="the AI connector" url={`${window.location.origin}/api/ecs/mcp/${key}`} open={false} />
        {(window.location.protocol !== "https:" || LOCAL.test(window.location.hostname)) && <p data-unreachable className="text-sm text-amber-400">AI services reach ECS over the internet, with https. This address has {window.location.protocol !== "https:" ? "no https" : "a name that only works in your own network"}, so it only works for a program on your own network.</p>}
        <p className="text-sm text-gray-400">In Claude: Customize, Connectors, +, Add custom connector, and paste the address. It needs no sign-in. Keep the address to yourself: it works for whoever has it, until you turn it off or change the event PIN.</p>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => turn(true)} disabled={busy} className={`${button} bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200`}>New address</button><button type="button" onClick={() => turn(false)} disabled={busy} className={`${button} text-red-400 hover:bg-red-500/10`}>Turn off</button></div>
      </> : <button type="button" onClick={() => turn(true)} disabled={busy} className={`${button} bg-cyan-500 hover:bg-cyan-400 text-gray-950`}>Turn on</button>}
    </section>
  );
}

/** Addresses for other programs: the forms of Paper Forms as web pages, and the AI connector. */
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
        {activeEvent && <AiConnector key={eventId} eventId={eventId} name={activeEvent.name} />}
      </div>
    </div>
  );
}
