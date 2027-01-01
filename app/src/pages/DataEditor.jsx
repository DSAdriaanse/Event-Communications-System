import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Plus, Save, Trash2, Undo2, Upload } from "lucide-react";
import { db, saveDataTable } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { useEvent } from "@/components/EventContext";
import { blank, changedIn, fromText, headings, isBlank, isChanged, problems, readCells, readFile, tableOf, TABLES, toCsv, toSave, withServer } from "@/lib/dataTable";
import { useMode } from "@/lib/mode";
import { accessOf } from "@/lib/modules";
import { waypointsOf } from "@/lib/overlays";
import { newId } from "@/lib/sightings";
import { useSite } from "@/lib/site";
import { steady } from "@/lib/steady";

const button = "flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed";
const gray = `${button} bg-gray-800 hover:bg-gray-700 text-gray-200`;
const plural = (n, one) => `${n} ${n === 1 ? one : one === "frequency" ? "frequencies" : `${one}s`}`;
const fresh = (table) => blank(table, newId().slice(0, 15));
// what is not saved yet stays while somebody looks at another page, until the browser is closed or the event is changed
let drafts = { eventId: "", rows: {} };

/** One row. Only drawn again when something in it changes: a table can have hundreds. */
const Row = memo(function Row({ table, row, at, bad, checked, choices, onCell, onCheck, onGone, onPick, onPaste, onKey }) {
  const changed = new Set(row.id ? changedIn(table, row) : []);
  const state = row.gone ? "gone" : bad ? "bad" : !row.id ? (isBlank(table, row) ? "blank" : "new") : changed.size ? "changed" : "same";
  const edge = { gone: "border-l-red-500", bad: "border-l-amber-400", new: "border-l-emerald-500", changed: "border-l-cyan-400" }[state] || "border-l-transparent";
  return (
    <tr data-row={row.id || "new"} data-state={state} className={row.gone ? "opacity-50" : ""}>
      <td className={`sticky left-0 z-10 bg-gray-900 border-b border-gray-800 border-l-4 ${edge} px-2 align-top pt-2.5`}><input type="checkbox" aria-label={`Select row ${at + 1}`} checked={checked} disabled={state === "blank"} onChange={() => onCheck(row.key)} className="accent-cyan-500" /></td>
      {table.columns.map((c, i) => {
        const wrong = bad?.[c.f], theirs = row.theirs?.[c.f], v = row.now[c.f] || "", list = choices[c.f];
        return (
          <td key={c.f} className={`border-b border-r border-gray-800 p-0 align-top ${i === 0 ? "sticky left-9 z-10 bg-gray-900" : ""}`} style={{ minWidth: c.w }}>
            {(() => {
              const look = `w-full px-2 py-2 text-sm bg-transparent focus:outline-none focus:ring-2 focus:ring-inset focus:ring-cyan-500 ${row.gone ? "line-through" : ""} ${wrong ? "bg-amber-500/20 text-amber-200" : changed.has(c.f) || state === "new" ? "bg-cyan-500/10 text-white" : "text-gray-200"}`;
              const on = { "data-cell": `${at}:${i}`, "aria-label": `${c.label}, row ${at + 1}`, "aria-invalid": !!wrong, title: wrong || undefined, disabled: row.gone, onPaste: (e) => onPaste(e, at, i), onKeyDown: (e) => onKey(e, at, i) };
              // what was pasted and is not in the list stays visible, with what is wrong under it
              if (["list", "choice"].includes(c.kind)) return <select {...on} value={v} onChange={(e) => onCell(row.key, c.f, e.target.value)} className={`${look} [&>option]:bg-gray-800 [&>option]:text-white`}><option value="" />{(v && !list.includes(v) ? [v, ...list] : list).map((x) => <option key={x}>{x}</option>)}</select>;
              return <input {...on} value={v} list={list ? `dt-${table.key}-${c.f}` : undefined} autoComplete="off" spellCheck={false} placeholder={at === 0 && state === "blank" ? c.label : ""} onChange={(e) => onCell(row.key, c.f, e.target.value)} onBlur={() => onCell(row.key, c.f, null)} className={look} />;
            })()}
            {wrong && <p data-wrong={c.f} className="px-2 pb-1.5 text-[11px] leading-tight text-amber-400 whitespace-normal">{wrong}</p>}
            {theirs !== undefined && <p className="px-2 pb-2 flex flex-wrap gap-1.5"><button type="button" onClick={() => onPick(row.key, c.f, false)} className="px-2 py-1 rounded bg-gray-700 text-[11px] text-white">Take theirs</button><button type="button" onClick={() => onPick(row.key, c.f, true)} className="px-2 py-1 rounded bg-cyan-500 text-[11px] font-semibold text-gray-950">Keep mine</button></p>}
          </td>);
      })}
      <td className="border-b border-gray-800 px-2 align-top pt-2 whitespace-nowrap text-right">
        {bad?.[""] && <span className="mr-2 text-[11px] text-amber-400">{bad[""]}</span>}
        {state !== "blank" && <button type="button" onClick={() => onGone([row.key])} aria-label={row.gone ? `Keep row ${at + 1} after all` : `Delete row ${at + 1}`} className="p-1 text-gray-500 hover:text-red-400">{row.gone ? <Undo2 className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}</button>}
      </td>
    </tr>);
});

function Editor({ event, tabs }) {
  const { lists: siteLists } = useSite(), offline = useOffline(), tz = event.timezone || "America/Phoenix";
  if (drafts.eventId !== event.id) drafts = { eventId: event.id, rows: {} };
  const [tab, setTab] = useState(tabs[0].key), [data, setData] = useState(null), [all, setAll] = useState(drafts.rows), [checked, setChecked] = useState(new Set()), [busy, setBusy] = useState(false), [note, setNote] = useState(null), [search, setSearch] = useState(""), [bulk, setBulk] = useState({ f: "", v: "" });
  const grid = useRef(null), file = useRef(null), table = tableOf(tab), rows = all[tab] || [];
  useEffect(() => { drafts.rows = all; }, [all]);
  const ctx = useMemo(() => ({ tz, lists: Object.fromEntries(siteLists.map((l) => [l.key, l.items])), operators: data?.operators || [], stations: data?.aide_stations || [], frequencies: data?.frequencies || [], waypoints: data?.waypoints || [] }), [tz, siteLists, data]);

  // what the server has now, also when somebody else saves something while this page is open
  const load = useCallback(async () => {
    const E = { event_id: event.id }, got = await Promise.all([...TABLES.map((t) => db[t.entity].filter(E)), db.eventOverlays.filter(E).catch(() => [])]);
    const d = { ...Object.fromEntries(TABLES.map((t, i) => [t.key, got[i]])), waypoints: waypointsOf(got[TABLES.length]) };
    const byOrder = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0);
    d.aide_stations.sort(byOrder); d.frequencies.sort(byOrder); d.assignments.sort((a, b) => String(a.station_name).localeCompare(b.station_name) || String(a.start_time).localeCompare(b.start_time));
    const c = { tz, operators: d.operators, stations: d.aide_stations, frequencies: d.frequencies, waypoints: d.waypoints, lists: {} };
    setData(d);
    setAll((now) => Object.fromEntries(TABLES.map((t) => { const l = withServer(t, now[t.key] || [], d[t.key], c); return [t.key, l.length && isBlank(t, l.at(-1)) ? l : [...l, fresh(t)]]; })));
  }, [event.id, tz]);
  useEffect(() => {
    let gone = false;
    const go = () => load().catch(() => { if (!gone) setNote({ bad: true, text: "The tables could not be loaded. It is tried again when the connection is back." }); });
    go();
    const refresh = steady(load, 800, 5000), offs = TABLES.map((t) => db[t.entity].subscribe(refresh));
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [load]);

  const counts = useMemo(() => Object.fromEntries(TABLES.map((t) => [t.key, (all[t.key] || []).filter((r) => isChanged(t, r)).length])), [all]);
  const dirty = Object.values(counts).some(Boolean);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const bad = useMemo(() => (data ? problems(table, rows, ctx) : {}), [table, rows, ctx, data]), wrong = Object.values(bad).reduce((n, r) => n + Object.keys(r).length, 0);
  const choices = useMemo(() => Object.fromEntries(table.columns.map((c) => [c.f, c.kind === "list" ? ctx.lists[c.list] || [] : c.kind === "choice" ? (c.words ? Object.values(c.words) : c.options) : c.kind === "operator" ? ctx.operators.map((o) => [o.callsign, o.full_name]) : c.kind === "station" ? ctx.stations.map((s) => [s.name, s.station_id]) : c.kind === "frequency" ? ctx.frequencies.map((f) => [f.name, `${f.frequency_mhz || ""}`]) : c.kind === "waypoint" ? ctx.waypoints.map((w) => w.name) : null])), [table, ctx]);

  const ref = useRef({}); ref.current = { table, ctx };
  const change = useCallback((f) => { setNote(null); setAll((now) => { const t = ref.current.table, l = f(now[t.key] || []); return { ...now, [t.key]: l.length && isBlank(t, l.at(-1)) ? l : [...l, fresh(t)] }; }); }, []);
  // null: somebody left the cell. Then it is written as it will be saved ("general" becomes "General")
  const onCell = useCallback((key, f, v) => {
    if (v !== null) { change((l) => l.map((r) => (r.key === key ? { ...r, now: { ...r.now, [f]: v } } : r))); return; }
    setAll((now) => {
      const { table: t, ctx: c } = ref.current, l = now[t.key], r = l?.find((x) => x.key === key);
      if (!r || (r.now[f] || "") === (r.was[f] || "")) return now;
      const x = fromText(t.columns.find((y) => y.f === f), r.now[f], c), text = x.error ? r.now[f] : x.text;
      return text === r.now[f] ? now : { ...now, [t.key]: l.map((y) => (y === r ? { ...r, now: { ...r.now, [f]: text } } : y)) };
    });
  }, [change]);
  const onCheck = useCallback((key) => setChecked((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; }), []);
  const onGone = useCallback((keys) => change((l) => { const these = l.filter((r) => keys.includes(r.key)), back = these.every((r) => r.gone); return l.filter((r) => !(keys.includes(r.key) && (!r.id || r.lost))).map((r) => (keys.includes(r.key) ? { ...r, gone: !back } : r)); }), [change]);
  const onPick = useCallback((key, f, mine) => change((l) => l.map((r) => { if (r.key !== key) return r; const { [f]: t, ...theirs } = r.theirs; return { ...r, theirs, was: { ...r.was, [f]: t }, now: mine ? r.now : { ...r.now, [f]: t } }; })), [change]);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => (words.length ? rows.filter((r) => isChanged(table, r) || isBlank(table, r) || words.every((w) => Object.values(r.now).join(" ").toLowerCase().includes(w))) : rows), [rows, search, table]);   // eslint-disable-line react-hooks/exhaustive-deps
  const view = useRef(shown); view.current = shown;

  /** Rows of cells into the table. from: the row and column to start at; cols: the column of each cell, from a line of headings. Matches by callsign, name or ID when there are headings. */
  const put = useCallback((cells, { at = 0, cols, match }) => {
    const t = ref.current.table, same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase(), ids = [...new Set([t.id, ...t.unique])];
    let added = 0, filled = 0;
    setAll((now) => {
      added = filled = 0;
      let l = [...(now[t.key] || [])];
      const order = view.current.map((r) => r.key).slice(at), used = new Set();
      cells.forEach((line, n) => {
        const values = Object.fromEntries(line.map((v, i) => [cols[i], v]).filter(([f]) => f));
        if (!Object.keys(values).length || (match && !Object.values(values).some(Boolean))) return;
        let i = -1;
        if (match) { if (t.unique.length) for (const f of ids) { if (i < 0 && values[f]) i = l.findIndex((r) => !used.has(r.key) && !r.gone && same(r.now[f], values[f])); } }
        else if (order[n]) i = l.findIndex((r) => r.key === order[n]);
        if (i >= 0 && l[i].gone) return;
        if (i < 0) { i = l.findIndex((r) => isBlank(t, r) && !used.has(r.key)); if (i < 0) { l.push(fresh(t)); i = l.length - 1; } }
        if (isBlank(t, l[i])) added++; else filled++;
        used.add(l[i].key);
        const c = ref.current.ctx, tidy = Object.fromEntries(Object.entries(values).map(([f, v]) => { const x = fromText(t.columns.find((y) => y.f === f), v, c); return [f, x.error ? v : x.text]; }));
        // an empty cell in a file does not take away what is here
        if (match) Object.keys(tidy).forEach((f) => { if (!tidy[f] && l[i].now[f]) delete tidy[f]; });
        l[i] = { ...l[i], now: { ...l[i].now, ...tidy } };
      });
      if (!l.length || !isBlank(t, l.at(-1))) l.push(fresh(t));
      queueMicrotask(() => setNote({ text: `${[added && plural(added, `new ${t.one}`), filled && `${filled} ${filled === 1 ? "row" : "rows"} filled in`].filter(Boolean).join(", ") || "Nothing to add"}. Not saved yet: look it over, then press Save.` }));
      return { ...now, [t.key]: l };
    });
  }, []);
  const onPaste = useCallback((e, at, col) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n\r]/.test(text.replace(/[\r\n]+$/, ""))) return;          // one cell: as in any field
    e.preventDefault();
    const cells = readCells(text), t = ref.current.table, head = headings(t, cells[0]);
    if (head) put(cells.slice(1), { cols: head, match: true });
    else put(cells, { at, cols: cells.reduce((n, r) => Math.max(n, r.length), 0) ? t.columns.slice(col).map((c) => c.f) : [] });
  }, [put]);
  const loadFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    const cells = readFile(await f.text()), head = cells.length ? headings(table, cells[0]) : null;
    if (!head) { setNote({ bad: true, text: `The first line of the file has to be the headings, such as ${table.columns.slice(0, 3).map((c) => c.label).join(", ")}. Save an Excel file as CSV first.` }); return; }
    const skipped = cells[0].filter((h, i) => h && !head[i]);
    put(cells.slice(1), { cols: head, match: true });
    if (skipped.length) setTimeout(() => setNote((n) => ({ ...n, text: `${n?.text || ""} Columns that are not used here: ${skipped.join(", ")}.` })), 50);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(table, rows.filter((r) => !r.gone && !isBlank(table, r)).map((r) => r.now))], { type: "text/csv" })), a = document.createElement("a");
    a.href = url; a.download = `${event.name} ${table.label}`.replace(/[^\p{L}\p{N} _-]/gu, "").trim() + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const onKey = useCallback((e, at, col) => {
    const go = (y, x) => { const el = grid.current?.querySelector(`[data-cell="${y}:${x}"]`); if (el) { e.preventDefault(); el.focus(); el.select?.(); } };
    const plain = e.target.tagName === "INPUT" && !e.target.list;
    if (e.key === "Enter") go(at + (e.shiftKey ? -1 : 1), col);
    else if (e.key === "ArrowDown" && plain) go(at + 1, col);
    else if (e.key === "ArrowUp" && plain) go(at - 1, col);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { const above = view.current[at - 1], row = view.current[at], f = ref.current.table.columns[col].f; e.preventDefault(); if (above && row) onCell(row.key, f, above.now[f] || ""); }
    else if (e.key === "Escape") { const row = view.current[at], f = ref.current.table.columns[col].f; if (row) onCell(row.key, f, row.was[f] || ""); }
  }, [onCell]);

  const picked = rows.filter((r) => checked.has(r.key));
  const fill = () => { const c = table.columns.find((x) => x.f === bulk.f), x = fromText(c, bulk.v, ctx); change((l) => l.map((r) => (checked.has(r.key) && !r.gone ? { ...r, now: { ...r.now, [bulk.f]: x.error ? bulk.v : x.text } } : r))); };
  const save = async () => {
    const body = toSave(table, rows, data[table.key], ctx);
    if (body.gone.length) { const names = rows.filter((r) => r.gone).map((r) => r.was[table.id] || r.was.name || "one without a name"); if (!confirm(`Delete ${plural(names.length, table.one)}? ${names.slice(0, 12).join(", ")}${names.length > 12 ? " and others" : ""}`)) return; }
    setBusy(true); setNote(null);
    try {
      const r = await saveDataTable({ eventId: event.id, table: table.key, ...body });
      // first what was sent counts as the server's, so that it does not look like somebody else's
      const sent = new Map(rows.map((x) => [x.key, x]));
      setAll((now) => ({ ...now, [table.key]: now[table.key].filter((x) => !(x.gone && sent.get(x.key)?.gone)).map((x) => { const s = sent.get(x.key); return s && !isBlank(table, s) ? { ...x, id: x.id || x.key, was: { ...s.now }, theirs: {} } : x; }) }));
      setChecked(new Set());
      await load().catch(() => {});
      setNote({ good: true, text: `Saved: ${[r.added && `${r.added} added`, r.changed && `${r.changed} changed`, r.deleted && `${r.deleted} deleted`].filter(Boolean).join(", ") || "it was there already"}.${r.renamed ? ` ${plural(r.renamed, "assignment")} got the new name.` : ""}` });
    } catch (err) {
      await load().catch(() => {});
      setNote({ bad: true, text: err.status === 409 ? "Not saved: somebody else changed some of this meanwhile. Choose in the yellow cells which one counts, then save again." : err.status ? `Not saved, nothing was changed. ${err.message}` : "No answer from the server. Save again when the connection is back: nothing is added twice." });
    }
    setBusy(false);
  };
  const discard = () => { if (!confirm(`Throw away what you changed in ${table.label}?`)) return; setNote(null); setChecked(new Set()); setAll((now) => ({ ...now, [tab]: [...withServer(table, [], data[tab], ctx), fresh(table)] })); };
  const n = counts[tab];

  return (
    <div className="min-h-screen lg:h-screen bg-gray-950 p-4 sm:p-6 flex flex-col gap-3">
      <div><h1 className="text-2xl font-bold text-white">Event Data Editor</h1><p className="text-gray-500 text-sm mt-1">{event.name} · Type, or paste from a spreadsheet. Nothing is changed until you press Save.</p></div>
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => { setTab(t.key); setChecked(new Set()); setNote(null); setSearch(""); setBulk({ f: "", v: "" }); }} className={`${button} ${tab === t.key ? "bg-cyan-500/15 text-cyan-400 border border-cyan-500/30" : "bg-gray-900 text-gray-400 border border-gray-800 hover:text-white"}`}>{t.label}<span className="text-xs font-normal text-gray-500">{data ? data[t.key].length : ""}</span>{counts[t.key] > 0 && <span data-unsaved={t.key} className="px-1.5 rounded-full text-[11px] bg-cyan-500 text-gray-950">{counts[t.key]} not saved</span>}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-save disabled={!n || wrong > 0 || busy || offline || !data} onClick={save} className={`${button} bg-cyan-500 hover:bg-cyan-400 text-gray-950`}><Save className="w-4 h-4" /> {busy ? "Saving..." : n ? `Save ${plural(n, "change")}` : "Save"}</button>
        <button type="button" disabled={!n || busy} onClick={discard} className={gray}><Undo2 className="w-4 h-4" /> Discard</button>
        <button type="button" onClick={() => { const i = view.current.findIndex((r) => isBlank(table, r)), el = grid.current?.querySelector(`[data-cell="${i}:0"]`); el?.scrollIntoView({ block: "center" }); el?.focus(); }} className={gray}><Plus className="w-4 h-4" /> New row</button>
        <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv" onChange={loadFile} aria-label="File to load" className="hidden" />
        <button type="button" disabled={!data} onClick={() => file.current.click()} className={gray}><Upload className="w-4 h-4" /> Load CSV</button>
        <button type="button" disabled={!data} onClick={download} className={gray}><Download className="w-4 h-4" /> Download CSV</button>
        <input aria-label="Search this table" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="flex-1 min-w-[9rem] max-w-xs bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500/50" />
      </div>
      {picked.length > 0 && (
        <div data-bulk className="flex flex-wrap items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 px-3 py-2 text-sm text-gray-300">
          <b>{plural(picked.length, "row")} selected.</b> Set
          <select aria-label="Column to fill" value={bulk.f} onChange={(e) => setBulk({ f: e.target.value, v: "" })} className="bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-sm text-white"><option value="">column</option>{table.columns.filter((c) => !table.unique.includes(c.f)).map((c) => <option key={c.f} value={c.f}>{c.label}</option>)}</select> to
          <input aria-label="Value for these rows" list={choices[bulk.f] ? `dt-${table.key}-${bulk.f}` : undefined} value={bulk.v} onChange={(e) => setBulk({ ...bulk, v: e.target.value })} placeholder="value, or empty" className="bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-sm text-white" />
          <button type="button" disabled={!bulk.f} onClick={fill} className={`${gray} py-1.5`}>Fill in</button>
          <button type="button" onClick={() => onGone(picked.map((r) => r.key))} className={`${gray} py-1.5`}><Trash2 className="w-4 h-4" /> {picked.every((r) => r.gone) ? "Keep after all" : "Delete"}</button>
          <button type="button" onClick={() => setChecked(new Set())} className="px-2 text-gray-400 underline">None</button>
        </div>)}
      {offline && <p className="text-sm text-amber-400">No connection. What you typed stays here; save it when the connection is back.</p>}
      {note && <p data-note role={note.bad ? "alert" : "status"} className={`text-sm ${note.bad ? "text-red-400" : note.good ? "text-emerald-400" : "text-cyan-300"}`}>{note.text}</p>}
      {wrong > 0 && <p data-problems className="text-sm text-amber-400">{wrong === 1 ? "One cell needs" : `${wrong} cells need`} a look before this can be saved. {wrong > 1 && <button type="button" className="underline" onClick={() => { const el = grid.current?.querySelector('[aria-invalid="true"]'); el?.scrollIntoView({ block: "center", inline: "center" }); el?.focus(); }}>Show the first</button>}</p>}
      {Object.entries(choices).map(([f, l]) => l && <datalist key={f} id={`dt-${table.key}-${f}`}>{l.map((x) => (Array.isArray(x) ? <option key={x[0]} value={x[0]}>{x[1]}</option> : <option key={x} value={x} />))}</datalist>)}
      <div ref={grid} className="flex-1 min-h-[20rem] max-h-[75vh] lg:max-h-none overflow-auto rounded-xl border border-gray-800 bg-gray-900">
        {!data ? <p className="p-8 text-center text-sm text-gray-500">Loading...</p> : (
          <table className="border-separate border-spacing-0 text-left">
            <thead><tr>
              <th className="sticky top-0 left-0 z-30 bg-gray-800 border-b border-gray-700 px-2 w-9"><input type="checkbox" aria-label="Select all rows" checked={picked.length > 0 && shown.every((r) => checked.has(r.key) || isBlank(table, r))} onChange={(e) => setChecked(new Set(e.target.checked ? shown.filter((r) => !isBlank(table, r)).map((r) => r.key) : []))} className="accent-cyan-500" /></th>
              {table.columns.map((c, i) => <th key={c.f} style={{ minWidth: c.w }} className={`sticky top-0 ${i === 0 ? "left-9 z-30" : "z-20"} bg-gray-800 border-b border-r border-gray-700 px-2 py-2 text-xs font-semibold text-gray-300 whitespace-nowrap`}>{c.label}{c.must && <span className="text-cyan-400"> *</span>}</th>)}
              <th className="sticky top-0 z-20 bg-gray-800 border-b border-gray-700" />
            </tr></thead>
            <tbody>{shown.map((r, i) => <Row key={r.key} table={table} row={r} at={i} bad={bad[r.key]} checked={checked.has(r.key)} choices={choices} onCell={onCell} onCheck={onCheck} onGone={onGone} onPick={onPick} onPaste={onPaste} onKey={onKey} />)}</tbody>
          </table>)}
      </div>
      <p className="text-xs text-gray-500">Enter goes down, Tab goes right, Ctrl+D copies the cell above, Esc takes a change back. With a line of headings, pasted rows and files find their own columns, and fill in who is in the table already.</p>
    </div>);
}

/** Personnel, assignments, frequencies and positions as tables, for a lot at once. The pages themselves are for one at a time. */
export default function DataEditor() {
  const { activeEvent } = useEvent(), mode = useMode();
  if (!activeEvent) return <div className="min-h-screen bg-gray-950 p-6 text-sm text-gray-500">Select an event.</div>;
  const tabs = TABLES.filter((t) => accessOf(activeEvent, t.page, mode) === "modify");
  if (!tabs.length) return <div className="min-h-screen bg-gray-950 p-6 text-sm text-gray-500">This mode can not change Personnel, Assignments, Frequencies or Positions in this event.</div>;
  return <Editor key={activeEvent.id} event={activeEvent} tabs={tabs} />;
}
