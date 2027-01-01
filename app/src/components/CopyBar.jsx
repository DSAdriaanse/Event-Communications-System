import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { goBack, goLocal, netState } from "@/api/ecs";
import AskCard, { forgetLater } from "@/components/AskCard";
import { useEvent } from "@/components/EventContext";
import GoBack from "@/components/GoBack";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { useMode } from "@/lib/mode";
import { useWho } from "@/lib/who";

const clock = (iso, tz) => (formatEventDate(iso, tz) === formatEventDate(new Date().toISOString(), tz) ? formatEventTime : formatEventDateTime)(iso, tz, false);
const Warn = ({ children }) => <p className="flex items-start gap-2 text-sm text-amber-300"><TriangleAlert className="w-4 h-4 mt-0.5 flex-shrink-0" /> <span>{children}</span></p>;

/** What the server knows about net control, asked every half minute while it matters: { state, since, up, clock }. */
export function useNet(eventId, on) {
  const [net, setNet] = useState(null);
  useEffect(() => {
    setNet(null);
    if (!on || !eventId) return;
    let gone = false;
    const ask = () => netState(eventId).then((n) => { if (!gone) setNet(n); }, () => {});
    ask();
    const t = setInterval(ask, 30000);
    return () => { gone = true; clearInterval(t); };
  }, [eventId, on]);
  return net;
}

/** On the backup server, over every page of an event from the main server: how old it is, and the button to work on it when the main server is gone. Asks net control
 *  when the main server is gone for some minutes, and when it is back and stays. bare: only that, on pages that are not about the event */
export default function CopyBar({ event, bare }) {
  const { at, state, why, local, mine, primary, follow, unsure } = event.copy, tz = event.timezone, mode = useMode(), net = useNet(event.id, true), [open, setOpen] = useState("");          // "local" | "back": the window that is open
  const mayAct = mode === "nco" || mode === "", meant = mine && !follow;
  const down = !local && state !== "off" && meant && net?.fails >= net?.ask, steady = !!local && state !== "sending" && net?.oks >= net?.stable;
  useEffect(() => { if (net && !net.fails) forgetLater("down"); if (net && !net.oks) forgetLater("steady"); }, [net]);
  const press = "px-4 py-2 rounded-lg font-semibold text-gray-950";
  const card = !mayAct || open ? null : down ? <AskCard key="card" id="down" minutes={5} laterText="Keep waiting" title={`The main server does not answer for ${net.fails} min. Go local?`} action={<button type="button" onClick={() => setOpen("local")} className={`${press} bg-amber-500 hover:bg-amber-400`}>Go local</button>}><p>Net control can go on here, with everything as of {clock(at, tz)}.</p></AskCard>
    : steady ? <AskCard key="card" id="steady" tone="emerald" minutes={10} laterText="Not now" title={`The main server is back, and answers for ${net.oks} min without a gap. Go back?`} action={<button type="button" onClick={() => setOpen("back")} className={`${press} bg-emerald-500 hover:bg-emerald-400`}>Go back</button>}><p>First it only shows what would happen. Nothing is sent before you say so.</p></AskCard> : null;
  const bar = "px-4 sm:px-6 py-2 text-xs border-b flex flex-wrap items-center gap-x-3 gap-y-1";
  const shut = () => setOpen(""), back = open === "back" && <GoBack key="back" event={event} steady={!net || net.oks >= net.stable} send={goBack} close={shut} />;
  const start = open === "local" && <GoLocal key="local" event={event} net={net} meant={meant} primary={primary} at={clock(at, tz)} since={follow && clock(follow, tz)} close={shut} />;
  if (bare) return <>{card}{back}{start}</>;
  if (local) return <><p data-copy-bar={state} role="status" className={`${bar} text-cyan-200 bg-cyan-500/10 border-cyan-500/30`}>
    <span><b>Net control works on this server since {clock(local.at, tz)}.</b> Stations&apos; entries are as of {clock(at, tz)}, and after that what came by radio.</span>
    {state === "sending" ? <b>The work is on its way to the main server. Nothing can be changed until that is done.</b> : net?.up ? <span data-main-up>{net.oks >= net.stable ? `The main server is back, for ${net.oks} min without a gap.` : `The main server answers again. Checking that it stays: ${net.oks} of ${net.stable} min.`}</span> : net && <span>The main server does not answer.</span>}
    {state !== "sending" && unsure && <span className="text-amber-300">It is not known yet whether the main server has the work that was sent.</span>}
    {mayAct && state !== "sending" && net?.up && <button type="button" data-go-back onClick={() => setOpen("back")} className="px-3 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold">Go back</button>}
  </p>{card}{back}</>;
  return <>
    <p data-copy-bar={state} role="status" className={`${bar} ${state === "ok" ? "text-gray-300 bg-gray-900 border-gray-800" : "text-amber-300 bg-amber-500/10 border-amber-500/30"}`}>
      <span><b>Backup server: everything here is as of {clock(at, tz)}.</b> {follow ? `Net control works on the other backup server since ${clock(follow, tz)}. This is a copy of that,` : "It is a copy,"} and can only be read. {state !== "ok" && why}</span>
      {mayAct && <button type="button" data-go-local onClick={() => setOpen("local")} className="px-3 py-1 rounded-md bg-gray-800 hover:bg-gray-700 text-gray-100 font-semibold">{meant ? "Go local" : "Take over"}</button>}
    </p>
    {card}{back}{start}
  </>;
}

function GoLocal({ event, net, meant, primary, at, since, close }) {
  const { loadEvents } = useEvent(), { callsign } = useWho(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const off = Math.abs(net?.clock || 0);
  useEffect(() => { const f = (e) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [close]);
  const go = async () => {
    setBusy(true); setError("");
    try { await goLocal({ eventId: event.id, by: callsign, take: !meant }); await loadEvents(); close(); } catch (e) { setError(e.message); setBusy(false); }
  };
  return <div className="fixed inset-0 z-[10000] bg-black/70 flex items-center justify-center p-4">
    <div role="dialog" aria-modal="true" aria-label={meant ? "Go local" : "Take over"} className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-gray-900 border border-gray-700 rounded-xl p-5 space-y-4 text-sm text-gray-300">
      <h2 className="text-lg font-bold text-white">{meant ? "Go local" : "Take over on this server"}</h2>
      <p>Net control then works on this server, with everything as of <b className="text-white">{at}</b>. Nothing comes in from the main server anymore, so nothing overwrites what you do here.</p>
      {net?.up && <Warn>The main server answers. For a short drop, just wait.</Warn>}
      {!meant && since && <Warn>Net control works on the other backup server since {since}. Only take over when that one cannot be used anymore.</Warn>}
      {!meant && !since && <Warn>{primary ? `"${primary}" is meant for this.` : "No server was chosen for this."} Make sure that net control works on one server only.</Warn>}
      {off > 90 && <Warn>The clock of this server was {off > 5400 ? `${Math.round(off / 3600)} h` : `${Math.round(off / 60)} min`} {net.clock > 0 ? "ahead" : "behind"}. Set it right first, or the times of your entries are wrong.</Warn>}
      <div className="border border-gray-700 rounded-lg p-3 space-y-1"><p className="text-xs text-gray-500">Say on the radio</p><p data-radio-call className="text-white">&quot;All stations, net control is local. Work offline and relay by radio. Repeat what you entered after {at}.&quot;</p></div>
      <p className="text-xs text-gray-500">When the main server is back: <b>Go back</b>, in the bar at the top, brings this work there.</p>
      {error && <p role="alert" className="text-red-400">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" onClick={close} className="px-4 py-2 rounded-lg font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200">Cancel</button><button type="button" autoFocus onClick={go} disabled={busy} className="px-4 py-2 rounded-lg font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950 disabled:opacity-40">{meant ? "Go local" : "Take over"}</button></div>
    </div>
  </div>;
}
