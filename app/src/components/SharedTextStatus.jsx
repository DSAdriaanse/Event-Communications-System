import { Loader2, Save } from "lucide-react";
import { cleanRich } from "@/lib/safeHtml";

export function SaveButton({ text }) {
  const { status, save, theirs } = text;
  return (
    <button onClick={save} disabled={status === "saving" || theirs !== null} className="flex items-center gap-2 whitespace-nowrap px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:bg-gray-700 text-gray-950 font-semibold rounded-lg text-sm transition-all">
      {status === "saving" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {status === "saving" ? "Saving…" : status === "saved" ? "Saved ✓" : "Save"}
    </button>
  );
}

/** What went wrong with saving, and the other text when two people changed it at the same time. */
export function SharedTextNotice({ text }) {
  const { status, theirs, takeTheirs, keepMine } = text;
  if (theirs !== null) return (
    <div role="alert" data-conflict className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-4 space-y-3 text-sm text-amber-400">
      <p><b>Somebody else changed this text while you were typing.</b> Yours is not saved. This is theirs:</p>
      <div className="bg-gray-900 rounded-lg p-4 max-h-60 overflow-y-auto prose prose-invert max-w-none text-gray-200 text-sm" dangerouslySetInnerHTML={{ __html: cleanRich(theirs) || "<p>(empty)</p>" }} />
      <p className="text-xs text-gray-400">To keep both, copy what is missing into your text below, then save yours.</p>
      <div className="flex flex-wrap gap-3">
        <button onClick={keepMine} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 font-semibold">Save mine, replacing theirs</button>
        <button onClick={() => { if (confirm("Discard what you typed since your last save?")) takeTheirs(); }} className="px-4 py-2 rounded-lg text-gray-400 hover:text-white">Use theirs</button>
      </div>
    </div>
  );
  if (status === "failed") return <p role="alert" className="bg-red-500/10 border border-red-500/40 rounded-xl px-4 py-3 text-sm text-red-400">Not saved. It is tried again every few seconds: keep this page open.</p>;
  return null;
}
