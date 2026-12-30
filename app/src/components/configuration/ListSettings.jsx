import { useState } from "react";
import { ArrowDown, ArrowUp, Lock, Plus, Save, Trash2 } from "lucide-react";
import { saveList, useSite } from "@/lib/site";

let made = 0;
const row = (name, was = "") => ({ key: `r${++made}`, name, was });

/** The lists people pick from: roles, position types and so on. */
export default function ListSettings() {
  const { lists } = useSite();
  const keys = Object.keys(lists);
  const [key, setKey] = useState("role");
  const [form, setForm] = useState(null);            // null = as saved
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = lists[key];
  if (!list) return null;
  const rows = form || list.items.map((n) => ({ key: n, name: n, was: n }));
  const change = (fn) => { const next = rows.map((r) => ({ ...r })); fn(next); setForm(next); setMsg(null); };
  const names = rows.map((r) => r.name.trim().toLowerCase());
  const error = names.some((n) => !n) ? "Every line needs a name." : new Set(names).size !== names.length ? "A name is in the list twice." : "";
  const pick = (k) => { if (form && !confirm("Leave this list without saving?")) return; setKey(k); setForm(null); setMsg(null); };
  const save = async () => {
    setBusy(true); setMsg(null);
    try { await saveList(key, rows.map(({ name, was }) => ({ name: name.trim(), was }))); setForm(null); setMsg({ ok: true, text: "Saved. Others see it when they next load a page." }); }
    catch (e) { setMsg({ ok: false, text: e?.message || "Not saved. Check the connection." }); }
    setBusy(false);
  };
  const icon = "p-1.5 text-gray-500 hover:text-white disabled:opacity-20";
  return (
    <section data-config="lists" className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
      <div><h2 className="text-sm font-semibold text-white">Lists</h2><p className="text-xs text-gray-500 mt-1">What people can choose from, in every event. The first one is filled in on new records. A new name is changed wherever the old one was used; a name you remove stays on the records that have it.</p></div>
      <div className="flex flex-wrap gap-2">{keys.map((k) => <button key={k} type="button" onClick={() => pick(k)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${k === key ? "bg-cyan-500 text-gray-950" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}>{lists[k].title}</button>)}</div>
      {list.about && <p className="text-xs text-gray-400">{list.about}</p>}
      <div className="max-w-md space-y-1.5">
        {rows.map((r, i) => {
          const fixed = list.fixed.includes(r.was);
          return (
            <div key={r.key} data-item={r.name} className="flex items-center gap-1">
              <input aria-label={`Name ${i + 1}`} value={r.name} maxLength={40} readOnly={fixed} onChange={(e) => change((x) => { x[i].name = e.target.value; })} className={`flex-1 min-w-0 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-cyan-500/50 ${fixed ? "text-gray-400" : "text-white"}`} />
              <button type="button" title="Move up" disabled={i === 0} onClick={() => change((x) => { x.splice(i - 1, 0, x.splice(i, 1)[0]); })} className={icon}><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" title="Move down" disabled={i === rows.length - 1} onClick={() => change((x) => { x.splice(i + 1, 0, x.splice(i, 1)[0]); })} className={icon}><ArrowDown className="w-3.5 h-3.5" /></button>
              {fixed ? <span title="ECS itself uses this one" className="p-1.5 text-gray-600"><Lock className="w-3.5 h-3.5" /></span>
                : <button type="button" title="Remove" disabled={rows.length === 1} onClick={() => change((x) => { x.splice(i, 1); })} className={icon}><Trash2 className="w-3.5 h-3.5" /></button>}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={rows.length >= 40} onClick={() => change((x) => { x.push(row("")); })} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gray-800 hover:bg-gray-700 disabled:opacity-40 text-white"><Plus className="w-4 h-4" /> Add</button>
        <button onClick={save} disabled={busy || !form || !!error} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950"><Save className="w-4 h-4" /> Save list</button>
        {form && <button onClick={() => { setForm(null); setMsg(null); }} className="px-3 py-2 text-sm text-gray-400 hover:text-white">Cancel</button>}
        {error ? <span className="text-xs text-red-400">{error}</span> : msg && <span role="status" className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</span>}
      </div>
    </section>
  );
}
