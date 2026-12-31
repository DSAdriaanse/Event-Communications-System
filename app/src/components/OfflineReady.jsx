import { useEffect, useState } from "react";
import { Check, CloudOff } from "lucide-react";
import { readyForOffline } from "@/lib/phone";

/** Tells a volunteer, before they leave coverage, whether this page can be opened again without it. */
export default function OfflineReady({ eventId }) {
  const [ready, setReady] = useState(null);
  useEffect(() => {
    let gone = false;
    const look = () => readyForOffline(eventId).then((r) => { if (!gone) setReady(r); });
    look();
    const i = setInterval(look, ready ? 60000 : 4000);
    return () => { gone = true; clearInterval(i); };
  }, [eventId, ready]);
  if (ready === null) return null;
  return ready
    ? <p data-offline-ready="yes" className="flex items-center gap-1 text-xs text-emerald-400"><Check className="w-3 h-3" /> Opens offline</p>
    : <p data-offline-ready="no" className="flex items-center gap-1 text-xs text-amber-400"><CloudOff className="w-3 h-3" /> Offline: keep this page open</p>;
}
