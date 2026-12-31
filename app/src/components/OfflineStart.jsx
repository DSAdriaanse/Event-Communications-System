import Logo from "@/components/Logo";
import { WifiOff } from "lucide-react";
import { loadPhone } from "@/lib/phone";

export const who = (p) => [p.callsign, p.stationName && `at ${p.stationName}`].filter(Boolean).join(" ") || "without a station";

/** ECS was opened without a connection: go on at the station, or say what to do. */
export default function OfflineStart() {
  const p = loadPhone();
  return (
    <div data-offline-start className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm text-center">
        <Logo box="w-16 h-16 rounded-2xl" icon="w-7 h-7" className="mx-auto mb-6" />
        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 space-y-4">
          <WifiOff className="w-7 h-7 mx-auto text-red-400" />
          <h1 className="text-lg font-bold text-white">You are offline</h1>
          {p ? <>
            <p className="text-sm text-gray-400">You can still log bibs and requests for your station. They are kept on this device and sent when it is back online.</p>
            <a href="/VolunteerMobile" className="block w-full px-3 py-3 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-bold rounded-lg text-sm">Continue {who(p)}<span className="block text-xs font-normal">{p.eventName}</span></a>
            <p className="text-xs text-gray-500">The rest of ECS opens by itself when the connection is back.</p>
          </> : <p className="text-sm text-gray-400">This device has not been signed in to an event, and signing in needs a connection. Write entries on a paper form and give them to the radio operator.</p>}
        </div>
      </div>
    </div>
  );
}
