import { useEffect, useState } from "react";
import { useEvent } from "@/components/EventContext";
import { fetchReportKey } from "@/api/ecs";
import { Copy, Check, Terminal, BookOpen, ExternalLink } from "lucide-react";

const FUNCTION_BASE = `${window.location.origin}/api/functions/generatePrintableReport`;

const REPORTS = [
  { id: "1", label: "ICS 201 — Incident Briefing", desc: "Situational overview: stations, assignments, resource requests, and participants." },
  { id: "2", label: "ICS 204 — Assignment List", desc: "All operator-to-station assignments with roles and timing." },
  { id: "3", label: "ICS 205A — Communications List", desc: "Full frequency plan with tones, modes, and ConOps." },
  { id: "4", label: "ICS 213 — General Message", desc: "Every bulletin that was issued, one to a page. Radio messages are on ICS 309." },
  { id: "5", label: "ICS 309 — Communications Log", desc: "Formatted net traffic log for ICS recordkeeping." },
  { id: "6", label: "Resource Requests (ICS 213RR)", desc: "All open and closed resource requests for the event." },
  { id: "7", label: "Bib Report", desc: "Participant list with status updates and station sightings." },
  { id: "8", label: "Offline Snapshot", desc: "Full self-contained HTML snapshot — stations, operators, frequencies, and recent messages." },
  { id: "9", label: "Full Event Report", desc: "Comprehensive summary of the entire event including all data entities." },
];

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={copy}
      className="flex-shrink-0 p-1.5 rounded-md text-gray-500 hover:text-cyan-400 hover:bg-gray-700 transition-all"
      title="Copy URL"
    >
      {copied ? <Check className="w-4 h-4 text-cyan-400" /> : <Copy className="w-4 h-4" />}
    </button>
  );
}

function UrlBlock({ url }) {
  return (
    <div className="flex items-center gap-2 bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 mt-2">
      <code className="flex-1 text-xs text-cyan-300 font-mono break-all">{url}</code>
      <CopyButton text={url} />
      <a href={url} target="_blank" rel="noopener noreferrer"
        className="flex-shrink-0 p-1.5 rounded-md text-gray-500 hover:text-cyan-400 hover:bg-gray-700 transition-all"
        title="Open in new tab">
        <ExternalLink className="w-4 h-4" />
      </a>
    </div>
  );
}

export default function APIInterface() {
  const { activeEvent } = useEvent();

  const eventId = activeEvent?.id || "<EVENT_ID>";

  const [reportKey, setReportKey] = useState("");
  useEffect(() => {
    setReportKey("");
    if (!activeEvent?.id) return;
    let gone = false;
    fetchReportKey(activeEvent.id).then(k => { if (!gone) setReportKey(k); }).catch(() => {});
    return () => { gone = true; };
  }, [activeEvent?.id]);

  const buildUrl = (reportId) =>
    `${FUNCTION_BASE}?eventId=${eventId}&reportType=${reportId}&key=${reportKey || "<KEY>"}`;

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-4xl mx-auto space-y-8">

        {/* Header */}
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center flex-shrink-0 mt-1">
            <Terminal className="w-5 h-5 text-cyan-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">API Interface</h1>
            <p className="text-gray-500 text-sm mt-1">
              Use these pre-formatted URLs to pull live HTML reports directly from the ECS backend. The key in each link opens it without a login, so only share links with people who may see the event's contact details and log. Changing the event PIN makes old links stop working.
            </p>
          </div>
        </div>

        {/* Active event info */}
        {activeEvent && (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
            <BookOpen className="w-4 h-4 text-cyan-400 flex-shrink-0" />
            <div className="flex-1 min-w-[10rem]">
              <p className="text-xs text-gray-500">Active Event</p>
              <p className="text-sm font-semibold text-white truncate">{activeEvent.name}</p>
            </div>
            <div className="flex items-center gap-2 bg-gray-950 border border-gray-700 rounded-lg px-3 py-1.5">
              <code className="text-xs text-amber-300 font-mono">{activeEvent.id}</code>
              <CopyButton text={activeEvent.id} />
            </div>
          </div>
        )}

        {/* How it works */}
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">How It Works</h2>
          <p className="text-xs text-gray-400 leading-relaxed">
            All report URLs are simple <span className="text-cyan-400 font-mono">HTTP GET</span> requests to the <span className="text-cyan-400 font-mono">generatePrintableReport</span> backend function.
            The function returns a fully rendered <span className="text-cyan-400 font-mono">text/html</span> document you can open directly in a browser, embed in an iframe, or print.
          </p>
          <div className="bg-gray-950 border border-gray-700 rounded-lg p-3">
            <code className="text-xs text-gray-300 font-mono block break-all">
              GET {FUNCTION_BASE}<br />
              &nbsp;&nbsp;?eventId=<span className="text-amber-300">{"<EVENT_ID>"}</span><br />
              &nbsp;&nbsp;&amp;reportType=<span className="text-green-400">{"<REPORT_ID>"}</span><br />
              &nbsp;&nbsp;&amp;key=<span className="text-violet-300">{"<KEY>"}</span>
            </code>
          </div>
          <p className="text-xs text-gray-500">
            All three parameters are required. The response is an HTML document — open it directly in a browser tab or use it in automation pipelines.
          </p>
        </div>

        {/* Report URLs */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-white px-1">Report URLs</h2>
          {REPORTS.map(report => (
            <div key={report.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-gray-600 bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 font-mono">
                  {report.id}
                </span>
                <h3 className="text-sm font-semibold text-white">{report.label}</h3>
              </div>
              <p className="text-xs text-gray-500 pl-7">{report.desc}</p>
              <UrlBlock url={buildUrl(report.id)} />
            </div>
          ))}
        </div>

        {/* Notes */}
        <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 space-y-1">
          <p className="text-xs font-semibold text-amber-400">Notes</p>
          <ul className="text-xs text-amber-300/70 space-y-1 list-disc list-inside">
            <li>Reports are generated live from current database state — refresh the URL to get updated data.</li>
            <li>No API key is required. These endpoints are publicly accessible for any valid event ID.</li>
            <li>The Offline Snapshot (type 8) bundles all critical data into one printable file — ideal for field use without internet.</li>
          </ul>
        </div>

      </div>
    </div>
  );
}