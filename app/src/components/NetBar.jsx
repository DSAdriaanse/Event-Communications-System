import { useEffect } from "react";
import { setWorkOffline, useWorkOffline } from "@/api/workOffline";
import { useNet } from "@/components/CopyBar";
import { formatEventDateTime } from "@/lib/eventTime";
import { rememberBackup } from "@/lib/linkLost";

/** On the main server, for an event that has a backup server: net control went on there, or is not heard from. */
export default function NetBar({ event }) {
  const offline = useWorkOffline(), net = useNet(event.id, !offline);
  useEffect(() => { if (net?.address) rememberBackup(event.id, net); }, [event.id, net]);          // for when the server cannot be asked anymore
  if (offline || !net?.state) return null;
  const since = formatEventDateTime(net.since, event.timezone, false);
  return <div data-net-bar={net.state} role="status" className="px-4 sm:px-6 py-2 text-xs border-b text-amber-300 bg-amber-500/10 border-amber-500/30 flex flex-wrap items-center gap-x-3 gap-y-1">
    <span>{net.state === "local" ? <><b>Net control works on its own server since {since}, and does not see what is entered here.</b> Work offline, and relay by radio.</> : <><b>Net control may be offline: its server was last heard from {since}.</b> Listen to the radio. If net control says so, work offline and relay by radio.</>}</span>
    <button type="button" onClick={() => setWorkOffline(true)} className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-gray-950 font-semibold">Work offline</button>
  </div>;
}
