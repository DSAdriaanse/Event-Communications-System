import { Fragment } from "react";
import { accessTable, ENTRY_ONLY, MODES, NAMES, STANDARD_ACCESS, storeTable } from "@/lib/modules";
import { DEFAULT_SECTIONS } from "@/lib/nav";
import { arrange } from "@/lib/sidebar";
import { useSite } from "@/lib/site";

const LABEL = { off: "Off", read: "Read", modify: "Modify" }, COLOR = { off: "text-gray-500", read: "text-amber-300", modify: "text-cyan-300" };

/** What each mode can do with each page of an event, in the order and the sections of the sidebar. onChange gets the fields to store. */
export default function AccessTable({ event, onChange }) {
  const { sidebar } = useSite(), table = accessTable(event);
  const sections = arrange(DEFAULT_SECTIONS, sidebar).map((g) => ({ ...g, items: g.items.filter((p) => STANDARD_ACCESS[p]) })).filter((g) => g.items.length);
  const set = (page, mode, level) => onChange(storeTable({ ...table, [page]: { ...table[page], [mode]: level } }));
  return (
    <div data-access-table>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-gray-400">Pages by mode</span>
        <button type="button" onClick={() => onChange(storeTable(STANDARD_ACCESS))} className="text-xs text-cyan-400 hover:text-cyan-300">Reset to standard</button>
      </div>
      <div className="bg-gray-800/50 border border-gray-800 rounded-lg p-3 overflow-x-auto">
        <table className="w-full text-sm text-gray-300">
          <thead><tr className="text-left text-[11px] text-gray-500 align-bottom"><th />{MODES.map((m) => <th key={m.id} className="pb-1 pl-2 font-semibold">{m.label}</th>)}</tr></thead>
          <tbody>
            {sections.map((g) => <Fragment key={g.key}>
              <tr><th colSpan={4} className="pt-2 pb-0.5 text-left text-[10px] font-semibold text-gray-500 uppercase tracking-widest">{g.label}</th></tr>
              {g.items.map((page) => <tr key={page} data-page={page}>
                <td className="py-0.5 leading-tight">{NAMES[page]}</td>
                {MODES.map((m) => { const v = table[page][m.id]; return (
                  <td key={m.id} className="py-0.5 pl-2 w-20"><select aria-label={`${NAMES[page]}, ${m.label}`} value={v} onChange={(e) => set(page, m.id, e.target.value)} className={`w-20 bg-gray-800 border border-gray-700 rounded px-1 py-1 text-xs focus:outline-none focus:border-cyan-500/50 ${COLOR[v]}`}>
                    {Object.keys(LABEL).filter((x) => x !== "read" || v === "read" || !ENTRY_ONLY.includes(page)).map((x) => <option key={x} value={x}>{LABEL[x]}</option>)}</select></td>); })}
              </tr>)}
            </Fragment>)}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-gray-500 mt-1">Anybody can switch their mode in the sidebar, so this arranges the pages and does not lock them. Admins have everything. The order and the sections come from ECS Configuration.</p>
    </div>
  );
}
