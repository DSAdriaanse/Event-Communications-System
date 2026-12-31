import { useEffect, useState } from "react";
import { Check, CloudOff } from "lucide-react";
import { readyForOffline } from "@/lib/phone";

/** Says, before somebody leaves coverage, whether ECS can be opened again without it. all: every page, not only the volunteer page. */
export default function OfflineReady({ eventId, all = false }) {
  const [ready, setReady] = useState(null);
  useEffect(() => {
    let gone = false;
    const look = () => readyForOffline(eventId, all).then((r) => { if (!gone) setReady(r); });
    look();
    const i = setInterval(look, ready ? 60000 : 4000);
    return () => { gone = true; clearInterval(i); };
  }, [eventId, all, ready]);
  if (ready === null) return null;
  return ready
    ? <p data-offline-ready="yes" className="flex items-center gap-1 text-xs text-emerald-400"><Check className="w-3 h-3" /> Opens offline</p>
    : <p data-offline-ready="no" className="flex items-center gap-1 text-xs text-amber-400"><CloudOff className="w-3 h-3" /> Offline: keep this page open</p>;
}
