import { AlertTriangle, CloudOff, Loader2, RadioTower } from "lucide-react";
import { useOffline } from "@/api/live";

/** On a line that is only on this device so far: what becomes of it. */
export default function Waiting({ row }) {
  const offline = useOffline(), e = row.waiting;
  if (!e) return null;
  const [Icon, color, text] = e.refused ? [AlertTriangle, "text-red-400", "Refused by the server"]
    : e.relayed ? [RadioTower, "text-emerald-400", `Net control has it by radio${e.form ? `, ${e.form}` : ""}`]
    : e.handed ? [RadioTower, "text-amber-400", `In message ${e.sheet}, not confirmed yet`]
    : offline ? [CloudOff, "text-amber-400", "Saved here, waiting to be sent"] : [Loader2, "text-gray-400", "Sending..."];
  return <span data-waiting={e.refused ? "refused" : e.relayed ? "relayed" : e.handed ? "handed" : offline ? "waiting" : "sending"} className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${color}`}><Icon className={`w-3 h-3 ${Icon === Loader2 ? "animate-spin" : ""}`} /> {text}</span>;
}
