import { useEffect, useState } from "react";
import "@/lib/useTheme";          // the colors of this device
import ManualView from "@/components/ManualView";

const part = () => { try { return decodeURIComponent(window.location.hash.slice(1)); } catch { return ""; } };

/** /Manual: the manual in a window of its own. Needs no sign-in, there is nothing of an event in it. */
export default function Manual() {
  const [at, setAt] = useState(part);
  useEffect(() => {
    document.title = "ECS Manual";
    const f = () => setAt(part());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return <div data-manual-page className="h-[100dvh] bg-gray-950 print:h-auto"><ManualView part={at} onPart={(id) => { window.location.hash = id; }} print /></div>;
}
