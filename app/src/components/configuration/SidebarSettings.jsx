import { useState } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import { ArrowDown, ArrowUp, GripVertical, Plus, Save, Trash2 } from "lucide-react";
import { DEFAULT_SECTIONS, PAGES } from "@/lib/nav";
import { arrange, sidebarError } from "@/lib/sidebar";
import { saveSite, useSite } from "@/lib/site";

let made = 0;

/** The sections of the sidebar for everybody: add, rename, move, remove, and drag pages between them. */
export default function SidebarSettings() {
  const { sidebar } = useSite();
  const [form, setForm] = useState(null);           // null = as saved
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const groups = form || arrange(DEFAULT_SECTIONS, sidebar), error = sidebarError(groups);
  const change = (fn) => { const next = groups.map((g) => ({ ...g, items: [...g.items] })); setForm(fn(next) || next); setMsg(null); };
  const move = (i, d) => change((g) => { const [x] = g.splice(i, 1); g.splice(i + d, 0, x); });
  const remove = (i) => change((g) => { const [x] = g.splice(i, 1); g[Math.max(0, i - 1)].items.push(...x.items); });
  const drop = ({ source: a, destination: b }) => { if (b) change((g) => { const [x] = g[Number(a.droppableId)].items.splice(a.index, 1); g[Number(b.droppableId)].items.splice(b.index, 0, x); }); };
  const save = async (value) => {
    setBusy(true); setMsg(null);
    try { await saveSite("sidebar", value && value.map((g) => ({ ...g, label: g.label.trim() }))); setForm(null); setMsg({ ok: true, text: "Saved. Others see it when they next load a page." }); }
    catch (e) { setMsg({ ok: false, text: e?.response?.message || "Not saved. Check the connection." }); }
    setBusy(false);
  };
  const icon = "p-1.5 text-gray-500 hover:text-white disabled:opacity-20";
  return (
    <section data-config="sidebar" className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
      <div><h2 className="text-sm font-semibold text-white">Sidebar</h2><p className="text-xs text-gray-500 mt-1">The sections everybody sees. Drag pages between them. Saving replaces what people arranged on their own device. A section without pages is not shown.</p></div>
      <DragDropContext onDragEnd={drop}>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {groups.map((g, i) => (
            <div key={g.key} data-section={g.label} className="border border-gray-800 rounded-lg">
              <div className="flex items-center gap-1 p-2 border-b border-gray-800">
                <input aria-label={`Name of section ${i + 1}`} value={g.label} maxLength={40} onChange={(e) => change((x) => { x[i].label = e.target.value; })} className="flex-1 min-w-0 bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
                <button type="button" title="Move up" disabled={i === 0} onClick={() => move(i, -1)} className={icon}><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" title="Move down" disabled={i === groups.length - 1} onClick={() => move(i, 1)} className={icon}><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" title="Remove section" disabled={groups.length === 1} onClick={() => { if (!g.items.length || confirm(`Remove "${g.label}"? Its pages move to "${groups[i === 0 ? 1 : i - 1].label}".`)) remove(i); }} className={icon}><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              <Droppable droppableId={String(i)}>{(d) => (
                <div ref={d.innerRef} {...d.droppableProps} className="p-1.5 min-h-[3rem]">
                  {g.items.map((page, k) => {
                    const [label, Icon] = PAGES[page];
                    return <Draggable key={page} draggableId={page} index={k}>{(x) => <div ref={x.innerRef} {...x.draggableProps} {...x.dragHandleProps} data-page={page} className="flex items-center gap-2 px-2 py-1.5 rounded text-sm text-gray-300 hover:bg-gray-800"><GripVertical className="w-3.5 h-3.5 text-gray-600" /><Icon className="w-4 h-4 text-gray-500" />{label}</div>}</Draggable>;
                  })}
                  {d.placeholder}
                </div>)}</Droppable>
            </div>))}
        </div>
      </DragDropContext>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={groups.length >= 12} onClick={() => change((g) => { g.push({ key: `own-${Date.now()}-${++made}`, label: "New section", items: [] }); })} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gray-800 hover:bg-gray-700 disabled:opacity-40 text-white"><Plus className="w-4 h-4" /> Add section</button>
        <button onClick={() => save(groups)} disabled={busy || !form || !!error} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950"><Save className="w-4 h-4" /> Save sidebar</button>
        <button onClick={() => { if (confirm("Go back to the original sections?")) save(null); }} disabled={busy || !sidebar} className="px-3 py-2 text-sm text-gray-400 hover:text-white disabled:opacity-40">Reset</button>
        {error ? <span className="text-xs text-red-400">{error}</span> : msg && <span role="status" className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</span>}
      </div>
    </section>
  );
}
