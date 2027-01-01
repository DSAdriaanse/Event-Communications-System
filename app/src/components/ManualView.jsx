import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, List, Printer, Search, X } from "lucide-react";
import { contents, html } from "virtual:manual";

const MAX = 30;
const btn = "flex items-center justify-center w-9 h-9 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 flex-shrink-0";

/** The text under each heading, to search in. */
function sections(root) {
  const list = [];
  for (const el of root.children) {
    if (/^H[1-6]$/.test(el.tagName)) list.push({ id: el.id, title: el.textContent, text: "" });
    else if (list.length) list[list.length - 1].text += ` ${[...(el.matches(".table") ? el.querySelectorAll("th,td") : [el])].map((x) => x.textContent).join(" ")}`;
  }
  return list.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() }));
}
/** Sections with all the words; those with them in the title first. */
function find(list, words) {
  const q = words.toLowerCase().split(/\s+/).filter(Boolean);
  if (!q.length) return [];
  return list.map((s) => {
    const title = s.title.toLowerCase(), text = s.text.toLowerCase();
    if (!q.every((w) => title.includes(w) || text.includes(w))) return null;
    const at = Math.max(0, text.indexOf(q.find((w) => text.includes(w)) || "") - 40);
    return { ...s, first: q.every((w) => title.includes(w)) ? 0 : 1, bit: `${at ? "…" : ""}${s.text.slice(at, at + 130)}${s.text.length > at + 130 ? "…" : ""}` };
  }).filter(Boolean).sort((a, b) => a.first - b.first);
}

/** The manual (docs/MANUAL.md), with its contents and a search. part: the id of the heading to show. */
export default function ManualView({ part, onPart, onClose, print }) {
  const body = useRef(null), text = useRef(null);
  const [menu, setMenu] = useState(false), [words, setWords] = useState(""), [list, setList] = useState([]), [big, setBig] = useState("");
  const inner = useMemo(() => ({ __html: html }), []);
  useEffect(() => { setList(sections(text.current)); }, []);

  const show = (id) => {
    const el = id ? text.current.querySelector(`#${CSS.escape(id)}`) : null;
    // lazy pictures above it would push it down again
    if (el) text.current.querySelectorAll("img").forEach((i) => { i.loading = "eager"; });
    const go = () => { if (body.current) body.current.scrollTop = el ? el.getBoundingClientRect().top - body.current.getBoundingClientRect().top + body.current.scrollTop - 8 : 0; };
    go();
    if (el) Promise.all([...text.current.querySelectorAll("img")].filter((i) => !i.complete).map((i) => new Promise((ok) => { i.onload = i.onerror = ok; }))).then(go);
  };
  useEffect(() => { setMenu(false); setWords(""); show(part); }, [part]);      // eslint-disable-line
  const open = (id) => { setMenu(false); setWords(""); if (onPart && id !== part) onPart(id); show(id); };

  const click = (e) => {
    const a = e.target.closest("a[href^='#']");
    if (a) { e.preventDefault(); open(a.getAttribute("href").slice(1)); return; }
    if (e.target.tagName === "IMG") setBig(e.target.src);
  };
  const found = find(list, words), searching = words.trim() !== "";
  const entry = (c) => <li key={c.id}><button type="button" onClick={() => open(c.id)} style={{ paddingLeft: `${(c.depth - 2) * 0.9 + 0.75}rem` }} className={`w-full text-left pr-3 py-1.5 rounded hover:bg-gray-800 ${c.depth === 2 ? "text-white font-semibold" : "text-gray-400"}`}>{c.text}</button></li>;

  return (
    <div className="h-full flex flex-col print:block">
      <div style={{ paddingTop: onClose ? "calc(0.5rem + env(safe-area-inset-top, 0px))" : undefined }} className="flex items-center gap-1 px-2 py-2 border-b border-gray-800 bg-gray-900 print:hidden">
        <button type="button" aria-label="Contents" title="Contents" aria-expanded={menu} className={btn} onClick={() => { setWords(""); setMenu((m) => !m); }}><List className="w-5 h-5" /></button>
        <label className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input type="search" aria-label="Search the manual" placeholder="Search the manual" value={words} onChange={(e) => setWords(e.target.value)} className="w-full bg-gray-800 border border-gray-700 rounded-lg pl-8 pr-2 py-1.5 text-base sm:text-sm text-white focus:outline-none focus:border-cyan-500/50" />
        </label>
        <button type="button" aria-label="To the top" title="To the top" className={btn} onClick={() => open("")}><ArrowUp className="w-5 h-5" /></button>
        {print && <button type="button" aria-label="Print" title="Print" className={btn} onClick={() => { text.current.querySelectorAll("img").forEach((i) => { i.loading = "eager"; }); setTimeout(() => window.print(), 300); }}><Printer className="w-5 h-5" /></button>}
        {onClose && <button type="button" aria-label="Close the manual" title="Close" className={btn} onClick={onClose}><X className="w-5 h-5" /></button>}
      </div>
      {(menu || searching) && (
        <nav aria-label={searching ? "Found" : "Contents"} className="flex-1 overflow-y-auto overscroll-contain px-2 py-3 text-sm print:hidden">
          {searching ? (
            <ul data-found className="space-y-1">
              {found.slice(0, MAX).map((s) => <li key={s.id}><button type="button" onClick={() => open(s.id)} className="w-full text-left px-3 py-2 rounded hover:bg-gray-800"><span className="block font-semibold text-white">{s.title}</span><span className="block text-xs text-gray-400">{s.bit}</span></button></li>)}
              {!found.length && <li className="px-3 py-2 text-gray-400">Nothing in the manual has all of these words.</li>}
            </ul>
          ) : <ul>{contents.filter((c) => c.depth <= 4 && c.id !== "contents").map(entry)}</ul>}
        </nav>
      )}
      <div ref={body} className={`flex-1 overflow-y-auto overscroll-contain print:block print:overflow-visible ${menu || searching ? "hidden" : ""}`}>
        <article ref={text} onClick={click} className="manual max-w-3xl mx-auto px-4 sm:px-6 py-5" dangerouslySetInnerHTML={inner} />
      </div>
      {big && (
        <div role="dialog" aria-label="Diagram" className="fixed inset-0 z-[10003] bg-white overflow-auto print:hidden" onClick={() => setBig("")}>
          <button type="button" aria-label="Close the diagram" className="fixed top-3 right-3 w-10 h-10 rounded-full bg-gray-950 text-gray-200 flex items-center justify-center"><X className="w-5 h-5" /></button>
          <img src={big} alt="" style={{ minWidth: "min(100%, 900px)", maxWidth: "none" }} className="mx-auto p-4" />
        </div>
      )}
    </div>
  );
}
