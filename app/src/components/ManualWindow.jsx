import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { later } from "@/lib/later";
import { openManual, partFor } from "@/lib/manual";

const ManualView = later(() => import("@/components/ManualView"), "The manual");

export function ManualButton({ page, small, className = "", children = "Manual" }) {
  return (
    <button type="button" data-manual-open onClick={() => openManual(partFor(page))} title="The manual, at this page" aria-label="Manual"
      className={`flex items-center gap-2 rounded-lg transition-all hover:text-gray-300 hover:bg-gray-800 ${small ? "justify-center p-1.5" : "w-full"} ${className}`}>
      <BookOpen className="w-3.5 h-3.5 flex-shrink-0" />{!small && children}
    </button>
  );
}

/** The manual over the page, where it has no window of its own. On a wide screen it takes the right side only. */
export function ManualLayer() {
  const [part, setPart] = useState(null);
  useEffect(() => { const f = (e) => setPart(e.detail || ""); window.addEventListener("ecs-manual", f); return () => window.removeEventListener("ecs-manual", f); }, []);
  useEffect(() => {
    if (part === null) return;
    const f = (e) => { if (e.key === "Escape") setPart(null); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [part]);
  if (part === null) return null;
  return (
    <div role="dialog" aria-label="Manual" data-manual-layer style={{ top: "var(--bar, 0px)" }} className="fixed bottom-0 right-0 z-[10000] w-full lg:w-[36rem] bg-gray-950 lg:border-l border-gray-700 shadow-2xl print:hidden">
      <ManualView part={part} onClose={() => setPart(null)} />
    </div>
  );
}
