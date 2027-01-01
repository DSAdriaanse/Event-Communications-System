import { useEffect, useRef, useState } from "react";
import { WifiOff, Check } from "lucide-react";
import { useCopyShown } from "@/api/copy";
import { useLive } from "@/api/live";
import { setWorkOffline, useWorkOffline } from "@/api/workOffline";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { useLinkLost, useSecond } from "@/lib/linkLost";
import { useOutbox } from "@/lib/outbox";

/** A red bar over every page while the server cannot be reached: what is on screen may be out of date. Not for blips under 2 s. */
export default function LiveStatus() {
  const live = useLive(), waiting = useOutbox().entries.length, copy = useCopyShown();
  const nco = useLinkLost(), gone = Math.max(0, Math.floor((useSecond(!!nco) - nco) / 1000));
  const today = copy && formatEventDate(copy.at, copy.tz) === formatEventDate(new Date().toISOString(), copy.tz);
  const mode = useWorkOffline();
  const [refused, setRefused] = useState(0), [readOnly, setReadOnly] = useState(false);
  useEffect(() => { let t; const f = (e) => { setReadOnly(e.detail || false); setRefused(Date.now()); clearTimeout(t); t = setTimeout(() => setRefused(0), 10000); }; window.addEventListener("ecs-not-saved", f); return () => { clearTimeout(t); window.removeEventListener("ecs-not-saved", f); }; }, []);
  const [show, setShow] = useState(null);      // null | "lost" | "back"
  const warned = useRef(false);
  useEffect(() => {
    if (!live) {
      const t = setTimeout(() => { warned.current = true; setShow("lost"); }, 2000);
      return () => clearTimeout(t);
    }
    if (!warned.current) return;
    warned.current = false;
    setShow("back");
    const t = setTimeout(() => setShow(null), 4000);
    return () => clearTimeout(t);
  }, [live]);
  const lost = show === "lost" || mode !== "";
  // the page moves down by the height of the bar (see index.css), so it covers nothing
  useEffect(() => { document.documentElement.classList.toggle("offline", lost); return () => document.documentElement.classList.remove("offline"); }, [lost]);
  const notSaved = refused > 0 && (
    <div role="alert" data-not-saved className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10002] w-[92vw] max-w-md px-4 py-3 rounded-xl text-sm shadow-xl print:hidden bg-red-600 text-white">{readOnly === "copy" ? <><b>Not saved.</b> This event is a copy from the main server, and can only be read here.</> : readOnly ? <><b>Not saved: this page is read only in your mode.</b> Switch the mode in the sidebar to change it.</> : <><b>Not saved: {mode === "on" ? "you are working offline" : "no connection"}.</b> Changes to what others also use do not wait on this device. Try again when you are back online.</>}</div>
  );
  const asOf = copy && <span data-as-of className="font-normal">As of {(today ? formatEventTime : formatEventDateTime)(copy.at, copy.tz, false)}</span>;
  if (mode) return (<>{notSaved}
    <div role="status" data-live-status={mode === "on" ? "chosen" : "connecting"} style={{ paddingTop: "env(safe-area-inset-top, 0px)" }} className="fixed top-0 inset-x-0 z-[10001] h-[var(--bar)] flex items-center justify-center gap-3 px-3 bg-amber-500 text-gray-950 text-sm sm:text-base font-bold whitespace-nowrap print:hidden">
      <WifiOff className="w-5 h-5 flex-shrink-0" /> <span>{mode === "on" ? <>Working offline {asOf}</> : "Connecting..."}</span>{waiting > 0 && <span className="hidden sm:inline font-normal">{waiting} waiting to be sent</span>}
      {mode === "on" && <button type="button" onClick={() => setWorkOffline(false)} className="px-3 py-1 rounded-md bg-gray-950 text-amber-400 text-xs font-semibold">Go online</button>}
    </div>
  </>);
  if (!show) return notSaved || null;
  if (lost) return (<>{notSaved}
    <div role="alert" data-live-status="lost" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }} className="fixed top-0 inset-x-0 z-[10001] h-[var(--bar)] flex items-center justify-center gap-2 px-3 bg-red-600 text-white text-sm sm:text-base font-bold whitespace-nowrap print:hidden">
      <WifiOff className="w-5 h-5 flex-shrink-0" /> <span>{nco ? <span data-link-lost>Net Control link offline <span className="tabular-nums">{Math.floor(gone / 60)}:{String(gone % 60).padStart(2, "0")}</span> {asOf}</span> : copy ? <><span className="hidden sm:inline">Network Problem: </span>You are Offline! {asOf}</> : "Network Problem: You are Offline!"}</span>{waiting > 0 && <span className="hidden sm:inline font-normal">{waiting} waiting to be sent</span>}
    </div>
  </>);
  return (
    <div role="status" data-live-status={show}
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10001] max-w-[92vw] flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold shadow-xl print:hidden bg-emerald-600 text-white">
      <Check className="w-4 h-4 flex-shrink-0" /> Reconnected. This page is up to date.
    </div>
  );
}
