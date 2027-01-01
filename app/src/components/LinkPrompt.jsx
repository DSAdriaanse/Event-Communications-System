import { useEffect } from "react";
import { ExternalLink } from "lucide-react";
import AskCard, { forgetLater } from "@/components/AskCard";
import { backupOf, useLinkLost, useLinkWatch, useSecond } from "@/lib/linkLost";
import { useMode } from "@/lib/mode";

/** On the main server's pages, for net control: the link is gone for some minutes, and there is a backup server to go on with. Only asks. */
export default function LinkPrompt({ event }) {
  const mode = useMode(), nco = mode === "nco" || mode === "";
  useLinkWatch(nco);
  const since = useLinkLost(), now = useSecond(!!since), place = since ? backupOf(event.id) : null;
  useEffect(() => { if (!since) forgetLater("link"); }, [since]);
  if (!since || now - since < (place?.ask || 3) * 60000) return null;
  const urls = place?.address || [];
  const big = "inline-flex items-center gap-2 px-4 py-2 rounded-lg font-semibold";
  return <AskCard id="link" minutes={5} laterText="Keep waiting" title="Network connection appears down. Switch to local backup?"
    action={urls[0] && <a href={urls[0]} target="_blank" rel="noopener" className={`${big} bg-amber-500 hover:bg-amber-400 text-gray-950`}>Open local backup <ExternalLink className="w-4 h-4" /></a>}>
    {navigator.onLine === false ? <p><b className="text-white">This device has no network at all.</b> Check its Wi-Fi or cable first: the backup server is on the local network too.</p>
      : <p>{urls[0] ? "It opens in a new tab, on the local network. Sign in with the event's PIN, and press Go local there." : "Open the address of the backup server on the local network, sign in with the event's PIN, and press Go local there."}</p>}
    {urls[0] && <p className="text-xs text-gray-500 break-all">{urls[0]}{urls.slice(1).map((u) => <span key={u}> or <a href={u} target="_blank" rel="noopener" className="text-cyan-400 underline">{u}</a></span>)}</p>}
  </AskCard>;
}
