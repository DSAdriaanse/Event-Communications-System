import { useEffect, useRef, useState } from "react";
import { Check, Loader2, TriangleAlert } from "lucide-react";
import { goBackStep } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { formatEventDateTime } from "@/lib/eventTime";
import { useWho } from "@/lib/who";

const KINDS = { events: "Event", operators: "Operator", aide_stations: "Position", assignments: "Assignment", frequencies: "Frequency", participants: "Bib", participant_status_updates: "Bib entry", resource_requests: "Request", event_logs: "Log", bulletins: "Bulletin", races: "Race", race_stops: "Station on the course", nco_tasks: "NCO task", event_documents: "Document", event_overlays: "Map file", relay_forms: "Radio form", reviews: "Review" };
const WHAT = { "deleted here": "Net control deleted it, and it was changed on the main server.", "deleted there": "Net control changed it, and it was deleted on the main server.", used: "Net control deleted it, and stations made entries for it." };
const words = (k) => k.replace(/_id$/, "").replace(/_/g, " ");
const n = (x, one, many) => x > 0 && `${x.toLocaleString("en-US")} ${x === 1 ? one : many}`;

const STEPS = [["prepare", "Preparing the work on this server"], ["files", "Sending documents"], ["send", "The main server checks it and saves it"], ["confirm", "No answer. Asking the main server whether it has it"], ["copy", "Making this server a copy again"]];
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** What is going on. It goes over as one package, so there are steps and a clock, and no percentage. usual: seconds that comparing took, which is the same work for the main server. */
function Progress({ eventId, usual }) {
  const [now, setNow] = useState({ step: "prepare" }), [seen, setSeen] = useState(["prepare"]), [s, setS] = useState(0), start = useRef(Date.now());
  useEffect(() => {
    let gone = false, busy = false;
    const look = async () => {
      setS(Math.round((Date.now() - start.current) / 1000));
      if (busy) return;
      busy = true;
      try { const x = await goBackStep(eventId); if (!gone && x.step) { setNow(x); setSeen((l) => (l.includes(x.step) ? l : [...l, x.step])); } } catch { /* the answer to Go back itself says how it went */ }
      busy = false;
    };
    const i = setInterval(look, 700); look();
    return () => { gone = true; clearInterval(i); };
  }, [eventId]);
  const at = STEPS.findIndex(([k]) => k === now.step), list = STEPS.filter(([k], i) => (["files", "confirm"].includes(k) ? seen.includes(k) : true) || i === at);
  return (
    <div data-progress role="status" className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3"><b className="text-white">Going back</b><span className="font-mono tabular-nums text-cyan-300">{clock(s)}</span></div>
      <ol className="space-y-2">{list.map(([k, text]) => { const i = STEPS.findIndex(([x]) => x === k), done = i < at, on = i === at;
        return <li key={k} data-step={k} data-state={done ? "done" : on ? "now" : "next"} className={`flex items-center gap-2 ${done ? "text-emerald-400" : on ? "text-white" : "text-gray-500"}`}>{done ? <Check className="w-4 h-4 flex-shrink-0" /> : on ? <Loader2 className="w-4 h-4 flex-shrink-0 animate-spin text-cyan-400" /> : <span className="w-4 h-4 flex-shrink-0 rounded-full border border-gray-600" />}<span>{text}{k === "files" && on && now.of > 0 ? `, ${now.n} of ${now.of}` : ""}</span></li>; })}</ol>
      <p className="text-xs text-gray-400">{usual > 1 ? `Comparing took ${usual} seconds, and this takes a little longer. ` : ""}Leave this page open. If it breaks off, nothing is lost and nothing gets in twice.</p>
    </div>);
}

/** Bring the work of net control back to the main server: first what would happen, then, when it was changed on both sides, which one counts, then all of it at once. */
export default function GoBack({ event, steady, send, close }) {
  const { loadEvents } = useEvent(), { callsign } = useWho(), tz = event.timezone;
  const [look, setLook] = useState(null), [answers, setAnswers] = useState({}), [busy, setBusy] = useState("look"), [error, setError] = useState(""), [done, setDone] = useState(null), usual = useRef(0);
  const ask = async (go) => {
    setBusy(go ? "go" : "look"); setError("");
    const began = Date.now();
    try {
      const r = await send({ eventId: event.id, by: callsign, go, answers });
      if (r.done) setDone(r); else { setLook(r); if (!go) usual.current = Math.round((Date.now() - began) / 1000); }
    } catch (e) { setError(e.message); }
    setBusy(""); loadEvents();
  };
  useEffect(() => { ask(false); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const show = (k, v) => (v === "" || v === null ? "(empty)" : /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(v) ? formatEventDateTime(v, tz, false) : /_id$/.test(k) ? "another one" : String(v).replace(/<[^>]*>/g, " ").slice(0, 300));
  const asks = look?.asks || [], open = asks.filter((a) => !answers[a.key]).length;
  const Side = ({ a, side, children }) => <label className={`flex-1 min-w-0 flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer ${answers[a.key] === side ? "border-cyan-500 bg-cyan-500/10" : "border-gray-700"}`}>
    <input type="radio" name={a.key} checked={answers[a.key] === side} onChange={() => setAnswers({ ...answers, [a.key]: side })} className="accent-cyan-500 mt-0.5" /><span className="min-w-0 break-words"><b className="block text-xs text-gray-400">{side === "mine" ? "Net control" : "Main server"}</b>{children}</span>
  </label>;
  return <div className="fixed inset-0 z-[10000] bg-black/70 flex items-center justify-center p-4">
    <div role="dialog" aria-modal="true" aria-label="Go back" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-gray-900 border border-gray-700 rounded-xl p-5 space-y-4 text-sm text-gray-300">
      <h2 className="text-lg font-bold text-white">{done ? "Net control is back on the main server" : "Go back to the main server"}</h2>
      {done ? <>
        <p className="flex items-start gap-2 text-emerald-400"><Check className="w-5 h-5 flex-shrink-0" /> <span>The work is on the main server: {[n(done.added, "record added", "records added"), n(done.changed, "changed", "changed"), n(done.deleted, "deleted", "deleted")].filter(Boolean).join(", ") || "nothing was different"}.{done.joined > 0 && ` ${done.joined} came both ways, and are in it once.`}</span></p>
        {done.review > 0 && <p className="text-amber-300">{done.review} {done.review === 1 ? "line does" : "lines do"} not agree with what the station sent. See Review on the main server.</p>}
        <p>Go on working on the main server. This one is a copy again.</p>
        <div className="border border-gray-700 rounded-lg p-3 space-y-1"><p className="text-xs text-gray-500">Say on the radio</p><p data-radio-call className="text-white">&quot;All stations, net control is back. Go online.&quot;</p></div>
        <div className="flex justify-end"><button type="button" autoFocus onClick={close} className="px-4 py-2 rounded-lg font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950">Done</button></div>
      </> : <>
        <p>What net control did here goes into the event on the main server, with what stations sent there meanwhile. All of it, or nothing. Nobody can change anything here while it is sent.</p>
        {!steady && <p className="flex items-start gap-2 text-amber-300"><TriangleAlert className="w-4 h-4 mt-0.5 flex-shrink-0" /> The main server only just came back. Wait a few minutes to see whether it stays.</p>}
        {busy === "look" && <p role="status" className="text-gray-500">Comparing...</p>}
        {look && <p data-look><b className="text-white">From here:</b> {[n(look.added, "record added", "records added"), n(look.changed, "changed", "changed"), n(look.deleted, "deleted", "deleted")].filter(Boolean).join(", ") || "nothing"}.{look.joined > 0 && ` ${look.joined} ${look.joined === 1 ? "is" : "are"} there already from the stations, and will be in it once.`}{look.review > 0 && ` ${look.review} will wait on Review.`}</p>}
        {asks.length > 0 && <div className="space-y-3"><p className="text-amber-300">{asks.length === 1 ? "One was" : `${asks.length} were`} changed on both sides. Which one counts?</p>
          {asks.map((a) => <fieldset key={a.key} data-ask={a.key} className="border border-gray-800 rounded-lg p-3 space-y-2"><legend className="px-1 text-xs text-gray-400">{KINDS[a.collection] || a.collection}</legend>
            <p className="text-white break-words">{String(a.name).replace(/<[^>]*>/g, " ")}</p>{WHAT[a.what] && <p className="text-xs text-gray-400">{WHAT[a.what]}</p>}
            <div className="flex flex-col sm:flex-row gap-2">
              {a.what === "changed" ? ["mine", "main"].map((side) => <Side key={side} a={a} side={side}>{a.fields.map((f) => <span key={f.name} className="block"><span className="text-gray-500">{words(f.name)}:</span> {show(f.name, f[side])}</span>)}</Side>)
                : <><Side a={a} side="mine">{a.what === "deleted there" ? "Keep it, as changed" : "Delete it"}</Side><Side a={a} side="main">{a.what === "deleted there" ? "Leave it deleted" : "Keep it"}</Side></>}
            </div></fieldset>)}</div>}
        {busy === "go" && <Progress eventId={event.id} usual={usual.current} />}
        {error && <p role="alert" className="text-red-400">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3"><button type="button" onClick={close} disabled={busy === "go"} className="px-4 py-2 rounded-lg font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 disabled:opacity-40">Stay here</button>
          {!look && !busy ? <button type="button" onClick={() => ask(false)} className="px-4 py-2 rounded-lg font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950">Try again</button>
            : <button type="button" onClick={() => ask(true)} disabled={!!busy || !look || open > 0} className="px-4 py-2 rounded-lg font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950 disabled:opacity-40">{busy === "go" ? "Sending..." : open > 0 ? `${open} to answer` : "Bring the work back"}</button>}</div>
      </>}
    </div>
  </div>;
}
