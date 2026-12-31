import { useRef, useState } from "react";
import { ImagePlus, Save } from "lucide-react";
import Logo from "@/components/Logo";
import { DEFAULT_BRANDING, saveSite, useSite } from "@/lib/site";

const FIELDS = [["short", "Short name", "Sidebar, reports, sender of e-mails"], ["org", "Organization", "About and sign-in pages"], ["app", "Name of the system", "About and sign-in pages, reports"], ["app_short", "Short name of the system", "Browser tab, phone header"], ["tagline", "Tagline", "About page", 200], ["area", "Area", "Bottom of the About page"]];
const MAX_CHARS = 400000;

/** The picture as a PNG that is small enough to send with every page. Keeps transparency. */
async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
    for (const size of [512, 384, 256, 128]) {
      const f = Math.min(1, size / Math.max(w, h)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * f)); c.height = Math.max(1, Math.round(h * f));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/png");
      if (data.length <= MAX_CHARS) return data;
    }
  } finally { URL.revokeObjectURL(url); }
  throw new Error("too large");
}

export default function BrandingSettings() {
  const { branding } = useSite();
  const [form, setForm] = useState(null);           // null = as saved
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const v = form || branding, set = (k, x) => { setForm({ ...v, [k]: x }); setMsg(null); };
  const save = async (value) => {
    setBusy(true); setMsg(null);
    try { await saveSite("branding", value); setForm(null); setMsg({ ok: true, text: "Saved. Others see it when they next load a page." }); }
    catch (e) { setMsg({ ok: false, text: e?.response?.message || "Not saved. Check the connection." }); }
    setBusy(false);
  };
  const pick = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (f) try { set("logo", await readLogo(f)); } catch { setMsg({ ok: false, text: "This picture cannot be used. Try a PNG or JPG." }); }
  };
  return (
    <section data-config="branding" className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
      <div><h2 className="text-sm font-semibold text-white">Branding</h2><p className="text-xs text-gray-500 mt-1">Name and logo in the app, and the name on reports and e-mails.</p></div>
      <div className="flex flex-wrap items-center gap-4">
        {v.logo ? <img src={v.logo} alt="Logo" className="w-20 h-20 object-contain rounded-lg bg-gray-800" /> : <Logo key={String(!!v.logo)} box="w-20 h-20 rounded-lg" icon="w-8 h-8" className={branding.logo ? "opacity-40" : ""} />}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => file.current.click()} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gray-800 hover:bg-gray-700 text-white"><ImagePlus className="w-4 h-4" /> {v.logo ? "Change logo" : "Add a logo"}</button>
          {v.logo && <button type="button" onClick={() => set("logo", "")} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Remove</button>}
          <input ref={file} type="file" accept="image/*" aria-label="Logo file" onChange={pick} className="hidden" />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        {FIELDS.map(([k, label, where, max = 80]) => <label key={k} className="text-xs text-gray-400">{label}<input value={v[k]} maxLength={max} onChange={(e) => set(k, e.target.value)} className="mt-1 w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" /><span className="block mt-1 text-gray-600">{where}</span></label>)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => save({ ...v, short: v.short.trim(), org: v.org.trim(), app: v.app.trim(), app_short: v.app_short.trim(), tagline: v.tagline.trim(), area: v.area.trim() })} disabled={busy || !form || !(v.app.trim() || v.app_short.trim())} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950"><Save className="w-4 h-4" /> Save branding</button>
        <button onClick={() => { if (confirm("Go back to the original names and logo?")) save(null); }} disabled={busy || JSON.stringify({ ...DEFAULT_BRANDING, ...branding }) === JSON.stringify(DEFAULT_BRANDING)} className="px-3 py-2 text-sm text-gray-400 hover:text-white disabled:opacity-40">Reset</button>
        {msg && <span role="status" className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</span>}
      </div>
    </section>
  );
}
