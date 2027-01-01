import { CloudOff } from "lucide-react";
import { copyInfo, copyNow } from "@/api/copy";
import { setWorkOffline, useWorkOffline } from "@/api/workOffline";

/** The switch at the bottom of the sidebar, for a connection that keeps coming and going. */
export default function WorkOffline({ eventId, small = false, className = "" }) {
  const on = useWorkOffline() === "on";
  const change = () => {
    const here = !on && copyNow()?.eventId === eventId, stored = !on && copyInfo()?.eventId === eventId;
    if (!on && !stored) {
      const said = here ? "The copy of this event is only in this tab, because this address is not https. Keep the tab open: after a reload you have to go online first.\n\nWhat you enter is kept on this device in any case.\n\nWork offline?"
        : `${window.isSecureContext ? "The copy of this event for working offline is not ready yet. Wait until the sidebar says \"Opens offline\", then try again." : "The copy of this event is not ready yet. Try again in a few seconds."}\n\nIf you go on without it: what you enter is kept here and sent later, but other pages can be empty, and after a reload you have to go online first.\n\nWork offline without a copy?`;
      if (!confirm(said)) return;
    }
    setWorkOffline(!on);
  };
  const title = on ? "Go online: send what is waiting" : "For a bad connection: nothing is sent or loaded until you go online again";
  if (small) return <button type="button" role="switch" aria-checked={on} aria-label="Work offline" title={title} onClick={change} className={`flex items-center justify-center p-1.5 rounded-lg transition-all ${on ? "text-amber-400 bg-amber-500/10" : "text-gray-600 hover:text-gray-300 hover:bg-gray-800"}`}><CloudOff className="w-3.5 h-3.5" /></button>;
  return (
    <button type="button" role="switch" aria-checked={on} aria-label="Work offline" title={title} onClick={change} className={`w-full flex items-center gap-2 rounded-lg transition-all hover:bg-gray-800 ${on ? "text-amber-400" : "text-gray-500 hover:text-gray-300"} ${className}`}>
      <CloudOff className="w-3.5 h-3.5" /> Work offline
      <span className={`ml-auto w-7 h-4 rounded-full p-0.5 transition-colors ${on ? "bg-amber-500" : "bg-gray-700"}`}><span className={`block w-3 h-3 rounded-full bg-white transition-transform ${on ? "translate-x-3" : ""}`} /></span>
    </button>
  );
}
