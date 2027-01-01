import { useEffect, useState } from "react";
import { Download, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { backupCopyFile, backupStatus, changeBackup } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { formatEventDateTime } from "@/lib/eventTime";
import { countsOf, downloadEventFile } from "@/lib/transfer";

const button = "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40", main = `${button} bg-cyan-500 hover:bg-cyan-400 text-gray-950`, side = `${button} bg-gray-800 hover:bg-gray-700 text-gray-200`;
const field = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50";
const card = "border border-gray-800 rounded-lg p-4 space-y-3";
const Warn = ({ children }) => <p role="alert" className="flex items-start gap-2 text-xs text-amber-400"><TriangleAlert className="w-4 h-4 flex-shrink-0" /> <span>{children}</span></p>;

/** A second ECS that keeps a copy of events (server: pb_hooks/lib/backup.js). Here for both: the one that is copied, and the one that copies. */
export default function BackupServer() {
  const { events } = useEvent();
  const [st, setSt] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(""), [key, setKey] = useState(null);         // { name, key }: a new key, shown once
  const [name, setName] = useState("");
  const [form, setForm] = useState(null);                            // { url, key, every } while somebody sets the backup server up
  const act = async (what, fn) => { setBusy(what); setError(""); try { const r = await fn(); if (r?.now) setSt(r); return r; } catch (e) { setError(e.message); } finally { setBusy(""); } };
  useEffect(() => {
    const load = () => backupStatus().then(setSt, () => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  if (!st) return null;
  const at = (iso, id) => (iso ? formatEventDateTime(iso, events.find((e) => e.id === id)?.timezone) : "none yet");
  const { main: m, source: s, round } = st, quiet = (x) => x.quiet, shared = (x) => x.shared && Date.parse(st.now) - Date.parse(x.shared) < (3 * x.every + 1) * 60000;
  const newKey = async () => {
    const r = await act("key", () => changeBackup("key", { name }));
    if (r) { setKey({ name: name.trim(), key: r.key }); setName(""); setSt(await backupStatus()); }
  };
  const revoke = async (k) => {
    if (!confirm(`Take the key of "${k.name}" back? That server gets nothing anymore; others go on. What it has already, it keeps. If it was lost, also change the PINs of the events that were on it.`)) return;
    if (await act("key", () => changeBackup("key", { revoke: k.id }))) setKey(null);
  };
  const connect = async () => { const r = await act("source", () => changeBackup("source", { on: true, ...form, every: Number(form.every) })); if (r) setForm(null); };
  const download = (c) => act(c.id, async () => { const f = await backupCopyFile(c.id); downloadEventFile(f, f.exported_at.slice(0, 16).replace("T", " ").replace(":", "")); return Object.keys(countsOf(f)).length && null; });

  return (
    <section data-config="backup" className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
      <div><h2 className="text-sm font-semibold text-white">Backup server</h2><p className="text-xs text-gray-500 mt-1">Not needed to use ECS. A second ECS, such as a Raspberry Pi at net control, that keeps a copy of events from this one, to read when the internet or this server is gone.</p></div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}

      {(!s?.on || m || st.copies.length > 0) && <div data-backup="main" className={card}>
        <h3 className="text-sm text-gray-200 font-semibold">{s?.on ? "A spare that follows this server" : m ? "This server is copied" : "Let another server copy from this one"}</h3>
        <p className="text-xs text-gray-400">{s?.on ? "For a second backup server: while net control works here, it copies the event from here, so the work is in two places. Make a key, and enter it there as the other backup server." : m ? "Switch on what may be copied per event: Events, Edit, Backup server." : "Make a key here, and enter it on the other server. It only opens events that you switch on: to copy them, and to bring net control's work back."} Every backup server needs a key of its own. Copies have names, phone numbers and the event&apos;s PIN, so keep a key as you would a password.</p>
        {m && !s?.on && m.events.length === 0 && <p className="text-xs text-gray-500">No event is switched on.</p>}
        {m?.keys.map((k) => <div key={k.id} data-backup-key={k.name} className="border-t border-gray-800 pt-3 space-y-1 text-xs text-gray-400">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><p><b className="text-sm text-gray-200">{k.name}</b> <span className="text-gray-500">key ending in <span className="font-mono">{k.hint}</span>, made {at(k.made)}</span></p><button type="button" onClick={() => revoke(k)} disabled={!!busy} className="text-gray-500 hover:text-red-400">Take the key back</button></div>
          {!k.seen ? <p className="text-gray-500">Has not asked for anything yet.</p> : <>
            {k.seen.address?.length > 0 && <p>On the local network: {k.seen.address.map((u, i) => <span key={u}>{i > 0 && ", "}<a href={u} target="_blank" rel="noopener" className="text-cyan-400 hover:text-cyan-300 break-all">{u}</a></span>)}</p>}
            {quiet(k.seen) && <Warn>Last heard from {at(k.seen.at)}.</Warn>}
            {shared(k.seen) && <Warn>Two servers use this key, so what it says here is of either one. Make a key for each.</Warn>}
            {m.events.map((e) => { const c = k.seen.copies[e.id]; return <div key={e.id} data-backup-event>{e.name}: last copy {at(c?.at, e.id)}{c?.state === "local" ? <Warn>Net control works there since {at(c.since, e.id)}.</Warn> : c?.state === "follow" ? ", from the other backup server" : c && c.state !== "ok" && <Warn>{c.why}</Warn>}</div>; })}
          </>}
        </div>)}
        {m?.before.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-gray-500 hover:text-gray-300">Events as they were before net control&apos;s work was brought back ({m.before.length})</summary>
          <ul className="mt-2 space-y-1 text-gray-400">{m.before.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-x-3"><span>{events.find((x) => x.id === o.event)?.name}, {at(o.at, o.event)}, {o.records.toLocaleString("en-US")} records</span><button type="button" disabled={!!busy} onClick={() => download(o)} className="flex items-center gap-1 text-cyan-400 hover:text-cyan-300"><Download className="w-3.5 h-3.5" /> Save event file</button></li>)}</ul>
        </details>}
        {key && <div role="status" className="space-y-1"><p className="text-xs text-amber-400">Copy the key for {key.name} now. It is not shown again.</p><input aria-label="Backup key" readOnly value={key.key} onFocus={(e) => e.target.select()} className={`${field} w-full font-mono text-xs`} /></div>}
        <form onSubmit={(e) => { e.preventDefault(); newKey(); }} className="flex flex-wrap gap-3">
          <input required maxLength={40} aria-label="Name of the backup server" placeholder="Name, such as Net control Pi" value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-64 max-w-full`} />
          <button disabled={!!busy || !name.trim()} className={m ? side : main}>Make a key</button>
        </form>
      </div>}

      <div data-backup="source" className={card}>
        <h3 className="text-sm text-gray-200 font-semibold">{s?.on ? "This server is the backup server" : "Make this server the backup server"}</h3>
        {s?.on && !form ? <>
          <p className="text-xs text-gray-400">Copies from <b className="text-gray-200">{s.url.replace(/^https?:\/\//, "")}</b> every {s.every} min, with the key ending in <span className="font-mono">{s.hint}</span>. Last round without a problem: {at(round?.ok)}.</p>
          <p className="text-xs text-gray-400">{s.address || s.found.length ? <>Net control finds it at <b className="text-gray-200 break-all">{s.address || s.found.join(" or ")}</b>. The main server is told at every round.</> : "Its address on the local network was not found. Enter it under Change, so that net control gets a button to it."} Net control is asked to go local after {s.ask} min without the main server, and to go back when that answers for {s.stable} min.</p>
          {s.follow && <p className="text-xs text-gray-400">Follows <b className="text-gray-200">{s.follow.url.replace(/^https?:\/\//, "")}</b> while net control works there, with the key ending in <span className="font-mono">{s.follow.hint}</span>.</p>}
          {round?.near && <Warn>{round.near} This only matters while net control works there.</Warn>}
          {round?.problem && <Warn>{round.problem} It is tried again every minute.</Warn>}
          {Math.abs(round?.clock || 0) > 90 && <Warn>The clock of this server is {Math.abs(round.clock) > 5400 ? `${Math.round(Math.abs(round.clock) / 3600)} h` : `${Math.round(Math.abs(round.clock) / 60)} min`} {round.clock > 0 ? "ahead of" : "behind"} the main server. Times of what is entered here would be wrong.</Warn>}
          {!round?.problem && st.copies.length === 0 && <p className="text-xs text-gray-500">No event is switched on, on the main server.</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => act("run", () => changeBackup("run", {}))} disabled={!!busy} className={main}><RefreshCw className={`w-4 h-4 ${busy === "run" ? "animate-spin" : ""}`} /> Copy now</button>
            <button type="button" onClick={() => setForm({ url: s.url, key: "", every: s.every, ask: s.ask, stable: s.stable, address: s.address, follow: { url: s.follow?.url || "", key: "" } })} disabled={!!busy} className={side}>Change</button>
            <button type="button" onClick={() => confirm("Stop copying? The copies that are here stay, and can still only be read.") && act("source", () => changeBackup("source", { on: false }))} disabled={!!busy} className={side}>Turn off</button>
          </div>
        </> : form ? <form onSubmit={(e) => { e.preventDefault(); connect(); }} className="space-y-3">
          <label className="block text-xs text-gray-400">Address of the main server<input required aria-label="Address of the main server" placeholder="https://ecs.example.org" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} className={`${field} mt-1 w-full`} /></label>
          <label className="block text-xs text-gray-400">Its key{s && <span className="text-gray-600"> (empty: the one that is here)</span>}<input type="password" autoComplete="off" aria-label="Key of the main server" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} className={`${field} mt-1 w-full font-mono`} /></label>
          <label className="block text-xs text-gray-400">Copy every (min)<input type="number" min="1" max="60" required aria-label="Copy every (min)" value={form.every} onChange={(e) => setForm({ ...form, every: e.target.value })} className={`${field} mt-1 block w-24`} /></label>
          <label className="block text-xs text-gray-400">Ask net control to go local when the main server is gone for (min)<input type="number" min="1" max="60" required aria-label="Ask to go local after (min)" value={form.ask} onChange={(e) => setForm({ ...form, ask: e.target.value })} className={`${field} mt-1 block w-24`} /></label>
          <label className="block text-xs text-gray-400">Ask to go back when it answers without a gap for (min)<input type="number" min="1" max="60" required aria-label="Ask to go back after (min)" value={form.stable} onChange={(e) => setForm({ ...form, stable: e.target.value })} className={`${field} mt-1 block w-24`} /></label>
          <label className="block text-xs text-gray-400">Address of this server on the local network<span className="text-gray-600"> (empty: {s?.found?.join(" or ") || "it finds out"})</span><input aria-label="Address on the local network" placeholder="http://192.168.1.20:8091" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={`${field} mt-1 w-full`} /></label>
          <details open={!!form.follow.url}><summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-300">This is a spare, next to another backup server</summary>
            <div className="mt-3 space-y-3"><p className="text-xs text-gray-500">When net control works on that one, this server copies the event from there every minute. Its key is made there, in this same section.</p>
              <label className="block text-xs text-gray-400">Address of the other backup server<input aria-label="Address of the other backup server" placeholder="http://192.168.1.20:8091" value={form.follow.url} onChange={(e) => setForm({ ...form, follow: { ...form.follow, url: e.target.value } })} className={`${field} mt-1 w-full`} /></label>
              <label className="block text-xs text-gray-400">Its key{s?.follow && <span className="text-gray-600"> (empty: the one that is here)</span>}<input type="password" autoComplete="off" aria-label="Key of the other backup server" value={form.follow.key} onChange={(e) => setForm({ ...form, follow: { ...form.follow, key: e.target.value } })} className={`${field} mt-1 w-full font-mono`} /></label></div>
          </details>
          <div className="flex gap-3"><button disabled={!!busy} className={main}><Save className="w-4 h-4" /> {busy ? "Copying" : "Save and copy now"}</button><button type="button" onClick={() => setForm(null)} className={side}>Cancel</button></div>
        </form> : <>
          <p className="text-xs text-gray-400">It asks the main server every few minutes, and keeps a whole copy of each event that is switched on there. Copies can only be read. Other events on this server are not touched.</p>
          <button type="button" onClick={() => setForm({ url: s?.url || "", key: "", every: s?.every || 5, ask: s?.ask || 3, stable: s?.stable || 5, address: s?.address || "", follow: { url: s?.follow?.url || "", key: "" } })} className={m ? side : main}>{s ? "Turn on again" : "Set up"}</button>
        </>}
        {st.copies.map((c) => <div key={c.id} data-backup-copy={c.state} className="border-t border-gray-800 pt-3 space-y-2 text-xs text-gray-400">
          <p><b className="text-gray-200">{c.name}</b>: last copy {at(c.at, c.id)}{c.records > 0 && `, ${c.records.toLocaleString("en-US")} records`}</p>
          {c.state === "local" && <p className="text-cyan-300">Net control works here since {at(c.since, c.id)}{c.by && ` (${c.by})`}.</p>}
          {c.state === "follow" && <p>From the other backup server, where net control works since {at(c.since, c.id)}.</p>}
          {!["ok", "local", "follow"].includes(c.state) && <Warn>{c.why}{c.state === "hold" && " The copy waits until you take it."}</Warn>}
          {c.state === "hold" && <button type="button" disabled={!!busy} onClick={() => confirm(`Take the copy of "${c.name}"? It replaces what is here now.`) && act("run", () => changeBackup("run", { allow: c.id }))} className={side}>Take the copy</button>}
          {c.state === "local" && <button type="button" disabled={!!busy} onClick={() => confirm(`Stop working on "${c.name}" here? It becomes a copy of the main server's event again. What was done here is not in that. It is kept below, to save as an event file.`) && act("drop", () => changeBackup("drop", { eventId: c.id }))} className={side}>Drop the work that was done here</button>}
          {c.state === "lost" && <button type="button" disabled={!!busy} onClick={() => confirm(`Copy "${c.name}" from the main server again, and do not follow the other backup server anymore? Only do this when the work that was done there is not needed, or is back on the main server.`) && act("run", () => changeBackup("run", { leave: c.id }))} className={side}>Copy from the main server instead</button>}
          {c.older.length > 0 && <details><summary className="cursor-pointer text-gray-500 hover:text-gray-300">Copies that are kept ({c.older.length})</summary>
            <p className="mt-2 text-gray-500">For a mistake on the main server: save one as an event file, and import it there under Data Export.</p>
            <ul className="mt-2 space-y-1">{c.older.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-x-3"><span>{o.kind === "work" && "Net control's work, "}{at(o.at, c.id)}, {o.records.toLocaleString("en-US")} records</span><button type="button" disabled={!!busy} onClick={() => download(o)} className="flex items-center gap-1 text-cyan-400 hover:text-cyan-300"><Download className="w-3.5 h-3.5" /> Save event file</button></li>)}</ul>
          </details>}
        </div>)}
      </div>
    </section>
  );
}
