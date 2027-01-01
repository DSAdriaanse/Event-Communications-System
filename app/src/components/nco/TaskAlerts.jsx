import { useMode } from "@/lib/mode";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlarmClock, AlertTriangle, Clock, Volume2, VolumeX, X } from "lucide-react";
import { formatEventTime } from "@/lib/eventTime";
import { useAuth } from "@/components/PinGate";
import { isCopy, isModuleEnabled } from "@/lib/modules";
import { chime, onTestAlert, setAlertPrefs, useAlertPrefs } from "@/lib/ncoAlerts";
import { isNetControl } from "@/lib/ncoTasks";
import { markDone, myCallsign, useNcoTasks } from "@/lib/useNcoTasks";
import { duration } from "@/lib/watch";

const LOOK = {
  soon: { box: "border-cyan-500/50", head: "text-cyan-400", icon: Clock },
  due: { box: "border-amber-500", head: "text-amber-400", icon: AlarmClock },
  overdue: { box: "border-red-500", head: "text-red-400", icon: AlertTriangle },
};
const AGAIN_MS = 5 * 60 * 1000;

/** Cards in the corner of every page, for whoever is net control: 5 minutes before a task, when it is due, and when it is overdue. */
export default function TaskAlerts({ event }) {
  const { isAdmin } = useAuth(), as = useMode();
  const { mode, sound } = useAlertPrefs();
  const [test, setTest] = useState(false);
  useEffect(() => onTestAlert(() => { setTest(true); chime(true); }), []);
  const { tasks, assignments, operators, t } = useNcoTasks(event);
  const [closed, setClosed] = useState({});         // task id -> { key, at }: the card that was closed on this device
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const rung = useRef(null);

  const mine = mode === "on" || (mode === "auto" && (isAdmin || as === "nco" || isNetControl(myCallsign(), event, assignments, t, operators)));
  const on = !!event && !isCopy(event) && event.status === "Active" && isModuleEnabled(event, "NetControl") && mine;
  const key = (x) => `${x.state.due}:${x.state.level}`;
  const cards = !on || !tasks ? [] : tasks.filter((x) => x.state.level !== "ok" && !(closed[x.id]?.key === key(x) && (x.state.level !== "overdue" || t - closed[x.id].at < AGAIN_MS)));

  // ring once per card, not for what was already open when the page was loaded
  const ringing = cards.filter((x) => x.state.level !== "soon").map((x) => `${x.id}:${key(x)}`).join();
  useEffect(() => {
    if (!on || !tasks) { rung.current = null; return; }
    const now = new Set(ringing ? ringing.split(",") : []);
    const fresh = rung.current && [...now].filter((k) => !rung.current.has(k));
    if (fresh?.length && sound) chime(fresh.some((k) => k.endsWith("overdue")));
    rung.current = new Set([...(rung.current || []), ...now]);
  }, [on, !tasks, ringing, sound]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!cards.length && !test) return null;
  const shown = window.innerWidth < 640 ? 1 : 3;
  const done = async (x) => {
    setBusy(x.id); setError("");
    try { await markDone(x, event); } catch { setError("Not saved. Check the connection and try again."); }
    setBusy("");
  };
  return (
    <div data-task-alerts role="status" className="fixed z-30 bottom-3 right-3 left-3 sm:left-auto sm:w-80 space-y-2">
      {test && (
        <div data-test-alert className="flex items-center gap-3 bg-gray-900 border border-l-4 border-cyan-500 rounded-xl shadow-xl shadow-black/50 px-4 py-3">
          <p className="flex-1 text-sm text-white">Test alert. Tasks show up here.</p>
          <button onClick={() => setTest(false)} title="Hide" className="p-1 text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
        </div>)}
      {error && <p role="alert" className="bg-gray-900 border border-red-500 rounded-xl px-4 py-2 text-xs text-red-400">{error}</p>}
      {cards.length > shown && <Link to="/NetControl" className="block bg-gray-900 border border-gray-700 rounded-xl px-4 py-2 text-xs text-gray-300 hover:text-white shadow-lg">{cards.length - shown} more on the NCO Task Assistant</Link>}
      {cards.slice(0, shown).map((x, i) => {
        const { level, due, late } = x.state, look = LOOK[level], Icon = look.icon;
        return (
          <div key={x.id} data-task-alert={level} className={`bg-gray-900 border-l-4 border rounded-xl shadow-xl shadow-black/50 px-4 py-3 ${look.box}`}>
            <div className="flex items-center gap-2">
              <Icon className={`w-4 h-4 flex-shrink-0 ${look.head}`} />
              <b className={`flex-1 text-xs ${look.head}`}>{level === "soon" ? `In ${Math.max(1, Math.ceil(-late / 60000))} min` : level === "due" ? "Due now" : `Overdue ${duration(late)}`} <span className="font-normal text-gray-500">{formatEventTime(new Date(due).toISOString(), event.timezone, false)}</span></b>
              {i === 0 && <button onClick={() => setAlertPrefs({ sound: !sound })} title={sound ? "Sound off" : "Sound on"} className="p-1 text-gray-500 hover:text-white">{sound ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}</button>}
              <button onClick={() => setClosed((c) => ({ ...c, [x.id]: { key: key(x), at: t } }))} title={level === "overdue" ? "Hide for 5 minutes" : "Hide"} className="p-1 -mr-1 text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex items-end justify-between gap-3 mt-1">
              <p className="text-sm text-white min-w-0">{x.label}</p>
              <button onClick={() => done(x)} disabled={busy === x.id} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-gray-950">Done</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
