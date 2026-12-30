import { useEffect, useRef, useState } from "react";
import { WifiOff, Check } from "lucide-react";
import { useLive } from "@/api/live";

/** A red bar over every page while the server cannot be reached: what is on screen may be out of date. Not for blips under 2 s. */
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
  const lost = show === "lost";
  // the page moves down by the height of the bar (see index.css), so it covers nothing
  useEffect(() => { document.documentElement.classList.toggle("offline", lost); return () => document.documentElement.classList.remove("offline"); }, [lost]);
  if (!show) return null;
  if (lost) return (
    <div role="alert" data-live-status="lost" className="fixed top-0 inset-x-0 z-[10001] h-[var(--bar)] flex items-center justify-center gap-2 px-3 bg-red-600 text-white text-sm sm:text-base font-bold whitespace-nowrap print:hidden">
      <WifiOff className="w-5 h-5 flex-shrink-0" /> Network Problem: You are Offline!
    </div>
  );
  return (
    <div role="status" data-live-status={show}
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10001] max-w-[92vw] flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold shadow-xl print:hidden bg-emerald-600 text-white">
      <Check className="w-4 h-4 flex-shrink-0" /> Reconnected. This page is up to date.
    </div>
  );
}
