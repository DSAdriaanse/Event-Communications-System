import { RadioTower } from "lucide-react";
import { copyInfo } from "@/api/copy";
import { useOffline } from "@/api/live";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { netOn } from "@/lib/fromNet";

export function netTime(ms, tz) {
  const at = new Date(ms).toISOString();
  return formatEventDate(at, tz) === formatEventDate(new Date().toISOString(), tz) ? formatEventTime(at, tz, false) : formatEventDateTime(at, tz, false);
}
/** On a page whose list has something from net control's last update in it. */
export default function NetNote({ col, event }) {
  const offline = useOffline(), u = offline && event ? netOn(col, event.id, Date.parse(copyInfo()?.eventId === event.id ? copyInfo().at : "") || 0) : null;
  if (!u) return null;
  return <p data-net-note className="flex items-start gap-2 text-sm text-cyan-300 bg-cyan-500/10 border border-cyan-500/30 rounded-xl px-4 py-3"><RadioTower className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>With update {u.number} from net control, as of {netTime(u.at, event.timezone)}. Only to look at: it is not sent back.</span></p>;
}
/** On one line that came from it. */
export const FromNet = ({ row, tz }) => (row.from_net ? <span data-from-net-row className="inline-flex items-center gap-1 text-xs text-cyan-400 whitespace-nowrap"><RadioTower className="w-3 h-3" /> net control, {netTime(row.from_net, tz)}</span> : null);
