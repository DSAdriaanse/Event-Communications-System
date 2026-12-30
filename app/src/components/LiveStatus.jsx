import { useEffect, useRef, useState } from "react";
import { WifiOff, Check } from "lucide-react";
import { useLive } from "@/api/live";

/** Tells people when what is on screen may be out of date. Short blips (under 2 s) are not worth a warning. */
export default function LiveStatus() {
  const live = useLive();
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
  if (!show) return null;
  const lost = show === "lost";
  return (
    <div role="status" data-live-status={show}
      className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[10001] max-w-[92vw] flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold shadow-xl print:hidden ${lost ? "bg-amber-500 text-gray-950" : "bg-emerald-600 text-white"}`}>
      {lost ? <WifiOff className="w-4 h-4 flex-shrink-0" /> : <Check className="w-4 h-4 flex-shrink-0" />}
      {lost ? "Connection lost. New messages are not arriving. Reconnecting…" : "Reconnected. This page is up to date."}
    </div>
  );
}
