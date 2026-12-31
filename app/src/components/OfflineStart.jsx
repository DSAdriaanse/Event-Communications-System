import Logo from "@/components/Logo";
import { WifiOff } from "lucide-react";
import { copyInfo } from "@/api/copy";
import { setWorkOffline, useWorkOffline } from "@/api/workOffline";
import { formatEventDateTime } from "@/lib/eventTime";
import { useOutbox } from "@/lib/outbox";
import { loadPhone } from "@/lib/phone";

export const who = (p) => [p.callsign, p.stationName && `at ${p.stationName}`].filter(Boolean).join(" ") || "without a station";

/** ECS was opened without a connection: go on at the station, open the event as it was, or say what to do. */
export default function OfflineStart({ onOpen }) {
  const p = loadPhone(), copy = onOpen && copyInfo(), left = useOutbox().entries.length, chosen = useWorkOffline() === "on";
  return (
    <div data-offline-start className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm text-center">
        <Logo box="w-16 h-16 rounded-2xl" icon="w-7 h-7" className="mx-auto mb-6" />
        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 space-y-4">
          <WifiOff className="w-7 h-7 mx-auto text-red-400" />
          <h1 className="text-lg font-bold text-white">{chosen ? "You are working offline" : "You are offline"}</h1>
          {p || copy ? <>
            <p className="text-sm text-gray-400">You can still log bibs and requests. They are kept on this device and sent when it is back online.</p>
            {p && <a href="/VolunteerMobile" className="block w-full px-3 py-3 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-bold rounded-lg text-sm">Continue {who(p)}<span className="block text-xs font-normal">{p.eventName}, volunteer page</span></a>}
            {copy && <button type="button" data-open-copy onClick={onOpen} className={`block w-full px-3 py-3 font-bold rounded-lg text-sm ${p ? "border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10" : "bg-cyan-500 hover:bg-cyan-400 text-gray-950"}`}>Open full ECS<span className="block text-xs font-normal">{copy.eventName}, as of {formatEventDateTime(copy.at, copy.tz, false)}</span></button>}
          </> : <p className="text-sm text-gray-400">There is no copy of an event on this device{window.isSecureContext ? "" : ", because this address is not https"}, so ECS cannot open without a connection. {chosen ? "Go online to continue, or write" : "Write"} entries on a paper form and give them to the radio operator.</p>}
          {left > 0 && <p data-kept className="text-sm text-emerald-400">{left === 1 ? "The entry" : `The ${left} entries`} you made here {left === 1 ? "is" : "are"} still stored, and will be sent when ECS is online again.</p>}
          {chosen && <button type="button" onClick={() => setWorkOffline(false)} className="block w-full px-3 py-3 border border-amber-500/40 text-amber-400 hover:bg-amber-500/10 font-bold rounded-lg text-sm">Go online</button>}
        </div>
      </div>
    </div>
  );
}
