import { useState } from "react";
import { Copy, Download, FileText } from "lucide-react";
import { copyText, saveText } from "@/lib/carry";
import { numbers } from "@/lib/exchange";

const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const main = "inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950";
const other = "inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700";

/** A text to send: copy it, save it as a file, or only the lines the other side asks for again. write(only): the text. count: how many lines it has. */
export default function CarryText({ name, count, write }) {
  const [only, setOnly] = useState("");
  const [said, setSaid] = useState("");
  const wanted = numbers(only).filter((n) => n <= count), text = write(wanted);
  const tell = (s) => { setSaid(s); setTimeout(() => setSaid(""), 5000); };
  return (
    <>
      <pre data-text className="max-h-72 overflow-auto rounded-lg bg-gray-950 border border-gray-800 p-3 text-xs text-gray-200 whitespace-pre">{text}</pre>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={main} onClick={async () => tell(await copyText(text) ? "Copied. Paste it in your radio program." : "Could not copy. Select the text above, or save it as a file.")}><Copy className="w-4 h-4" /> Copy text</button>
        <button type="button" className={other} onClick={() => { saveText(`ECS ${name}${wanted.length ? ` lines ${wanted.join("-")}` : ""}.txt`, text); tell("Saved. Attach it as it is."); }}><Download className="w-4 h-4" /> Save file</button>
        <span className="text-xs text-gray-500">{text.length} characters</span>
        <label className="flex items-center gap-2 text-xs text-gray-400 ml-auto">Only lines <input aria-label="Only lines" placeholder="all" value={only} onChange={(e) => setOnly(e.target.value)} className={`${field} w-24`} /></label>
      </div>
      {said && <p role="status" className="text-sm text-emerald-400">{said}</p>}
    </>
  );
}

/** Paste a text that came in, or choose or drop its file. */
export function LoadText({ label, hint, placeholder, onLoad, onError }) {
  const [raw, setRaw] = useState("");
  const take = (text) => { if (onLoad(text) !== false) setRaw(""); };
  const file = async (f) => { if (!f) return; if (f.size > 500000) { onError("This file is too large."); return; } take(await f.text()); };
  return (
    <div data-load className="space-y-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); file(e.dataTransfer.files[0]); }}>
      <p className="text-sm text-gray-400">{hint}</p>
      <textarea aria-label={label} value={raw} rows={4} spellCheck={false} onChange={(e) => setRaw(e.target.value)} placeholder={placeholder} className={`${field} w-full font-mono text-xs`} />
      <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={!raw.trim()} onClick={() => take(raw)} className={main}><FileText className="w-4 h-4" /> Load</button><input type="file" aria-label={`${label} as a file`} accept=".txt,text/plain" onChange={(e) => { file(e.target.files[0]); e.target.value = ""; }} className="text-sm text-gray-400" /></div>
    </div>
  );
}
