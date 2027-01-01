import { useEffect, useState } from "react";
import { Check, CloudOff, Loader2 } from "lucide-react";
import { readyForOffline } from "@/lib/phone";

/** Says, before somebody leaves coverage, whether ECS can be opened again without it. all: every page, not only the volunteer page. */
export default function OfflineReady({ eventId, all = false }) {
  const [ready, setReady] = useState(null);
  const possible = window.isSecureContext && "serviceWorker" in navigator;
  useEffect(() => {
    let gone = false;
    const look = () => readyForOffline(eventId, all).then((r) => { if (!gone) setReady(r); });
    look();
    const i = setInterval(look, ready ? 60000 : 4000);
    return () => { gone = true; clearInterval(i); };
  }, [eventId, all, ready]);
  if (ready === null) return null;
  if (ready) return <p data-offline-ready="yes" className="flex items-center gap-1 text-xs text-emerald-400"><Check className="w-3 h-3" /> Opens offline</p>;
  if (possible) return <p data-offline-ready="no" className="flex items-center gap-1 text-xs text-amber-400"><Loader2 className="w-3 h-3 animate-spin" /> Getting ready for offline...</p>;
  return <p data-offline-ready="no" title="Without a connection, ECS works for as long as this page stays open" className="flex items-center gap-1 text-xs text-gray-500"><CloudOff className="w-3 h-3" /> {window.isSecureContext ? "This browser can't open it offline" : "Can't open offline: needs https"}</p>;
}
