import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { useEvent } from "@/components/EventContext";
import RaceTag from "@/components/RaceTag";
import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";
import { escapeHtml, openPrint } from "@/lib/safeHtml";
import { assumptions, COUNTS, timingReport } from "@/lib/timing";
import { useWatch } from "@/lib/useWatch";
import { tracksInOut } from "@/lib/sightings";
import { quietStations } from "@/lib/watch";

const COLUMNS = [["Bib", "bib"], ["Name", "name"], ["Race", "race"], ["Status", "status"], ["Last entry", "last"], ["Mile", "mile"], ["Pace", "pace"], ["Average", "average"], ["Next", "next"], ["Due", "due"], ["Needs, gate", "needNext"], ["Needs, finish", "needFinish"]];
const TONE = { bad: "text-red-400 font-semibold", warn: "text-amber-400 font-semibold" };
const PAPER = { bad: "color:#b91c1c;font-weight:bold", warn: "color:#b45309;font-weight:bold" };
const SAY = "Pace: the last leg. Average: since the start, rest included. Needs: the pace it takes to the next gate and to the finish, to be there before they close. All in minutes per mile. This only knows what has been logged.";

/** How everybody is doing: a summary, who is overdue, who is behind, and all bibs. */
export default function TimingReport() {
  const { activeEvent, activeEventId, races } = useEvent();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const { data, all, t, stale } = useWatch(activeEventId, races);
  const [raceId, setRaceId] = useState("");
  if (!activeEventId) return <div className="min-h-screen bg-gray-950 flex items-center justify-center text-sm text-gray-500">Select an event first.</div>;

  const iso = (ms) => new Date(ms).toISOString(), day = (ms) => formatEventDate(iso(ms), tz);
  const time = (ms) => (day(ms) === day(t) ? formatEventTime : formatEventDateTime)(iso(ms), tz, false);
  const asOf = formatEventDateTime(iso(t), tz);
  const r = data && timingReport(data, races, t, { raceId, time });
  const quiet = data ? quietStations(all.filter((x) => !raceId || x.p.race_id === raceId)).map((q) => `${q.count} bibs are overdue at ${data.stations.find((s) => s.id === q.station_id)?.name}. The station may have stopped reporting.`) : [];
  const settings = races.filter((x) => !raceId || x.id === raceId).map((race) => ({ race, list: assumptions(race, tracksInOut(activeEvent), time) }));
  const gates = data?.stops.some((s) => s.cutoff);
  const columns = COLUMNS.filter(([, k]) => (k !== "race" || races.length > 1) && (!/^need/.test(k) || gates));
  const tables = r && [["Overdue", "Check on these bibs", r.overdue, "Nobody is overdue."], ...(r.long.length ? [["Too long in a station", "Still there, or was an OUT missed?", r.long, ""]] : []), ["Behind", "Not expected to make a closing gate", r.behind, "Nobody is behind."], ["All bibs", "", r.all, "No bibs yet."]];
  const summaryHead = [...(races.length > 1 ? ["Race"] : []), ...COUNTS, "Overdue", ...(tracksInOut(activeEvent) ? ["Too long in"] : []), "Behind", "Late"];
  const summaryRow = (s) => [...(races.length > 1 ? [s.race?.name || "No race"] : []), ...COUNTS.map((c) => s.counts[c]), s.overdue, ...(tracksInOut(activeEvent) ? [s.long] : []), s.behind, s.late];
  const cell = (row, k) => (k === "race" ? row.race?.label || row.race?.name || "" : String(row[k] || (k === "mile" && row.last ? 0 : "")));

  const print = () => {
    const e = escapeHtml, head = (h) => `<thead><tr>${h.map((x) => `<th>${e(x)}</th>`).join("")}</tr></thead>`;
    const list = ([title, hint, rows, empty]) => `<h3>${title} (${rows.length})${hint ? ` <small>${hint}</small>` : ""}</h3>${rows.length ? `<table>${head(columns.map(([h]) => h))}<tbody>${rows.map((row) => `<tr>${columns.map(([, k]) => `<td${k === "status" && row.tone ? ` style="${PAPER[row.tone]}"` : ""}>${k === "bib" ? `<b>${e(row.bib)}</b>` : e(cell(row, k))}${k === "status" ? row.notes.map((n) => `<div class="n">${e(n)}</div>`).join("") : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p>${empty}</p>`}`;
    openPrint(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Timing Report</title><style>
      @page { size: landscape; margin: 10mm; } body { font: 9pt Arial, sans-serif; color: #000; margin: 10mm; } h2 { margin: 0; font-size: 15pt; } h3 { margin: 16px 0 6px; font-size: 11pt; } small, .n { color: #555; font-weight: normal; } .n { font-size: 8pt; }
      table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { page-break-inside: avoid; } th, td { border: 1px solid #bbb; padding: 3px 5px; text-align: left; vertical-align: top; } th { background: #eee; font-size: 8pt; }
      @media print { body { margin: 0; } }</style></head><body>
      <h2>Timing Report</h2><p>${e(activeEvent?.name)}${raceId ? ` · ${e(races.find((x) => x.id === raceId)?.name)}` : ""} · <b>As of ${e(asOf)}</b>${stale ? " · <b>NO CONNECTION, may be out of date</b>" : ""}</p>
      ${settings.map(({ race, list: a }) => `<p class="n">${races.length > 1 ? `<b>${e(race.name)}.</b> ` : ""}${a.map(([k, v]) => `${e(k)}: <b>${e(v)}</b>`).join(" · ")}</p>`).join("")}
      <table>${head(summaryHead)}<tbody>${r.summary.map((s) => `<tr>${summaryRow(s).map((x) => `<td>${e(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      ${quiet.map((q) => `<p><b>${e(q)}</b></p>`).join("")}${tables.map(list).join("")}<p><small>${SAY}</small></p></body></html>`);
  };

  const control = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none";
  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <Link to="/BibWatch" className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> Timing</Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[13rem]"><h1 className="text-2xl font-bold text-white">Timing Report</h1><p className="text-gray-500 text-sm mt-1">{activeEvent?.name} · as of {asOf}</p></div>
          {races.length > 1 && <select aria-label="Race" value={raceId} onChange={(e) => setRaceId(e.target.value)} className={control}><option value="">All races</option>{races.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
          <button onClick={print} disabled={!r} className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm"><Printer className="w-4 h-4" /> Print</button>
        </div>
        {settings.length > 0 && (
          <div data-assumptions className="space-y-2 text-xs text-gray-500">
            {settings.map(({ race, list }) => (
              <div key={race.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <RaceTag race={race} races={races} />
                {list.map(([k, v]) => <span key={k}>{k}: <span className="text-gray-300">{v}</span></span>)}
              </div>))}
          </div>)}
        {stale && <p role="alert" className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">No connection. This report may be out of date.</p>}
        {r && <>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
            <table data-summary className="w-full text-sm text-left tabular-nums"><thead><tr>{summaryHead.map((h) => <th key={h} className="px-4 py-3 text-xs font-normal text-gray-500 whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>{r.summary.map((s) => <tr key={s.race?.id || "none"} className="border-t border-gray-800/60">{summaryRow(s).map((x, i) => <td key={summaryHead[i]} className={`px-4 py-3 whitespace-nowrap ${x && /Overdue|Behind/.test(summaryHead[i]) ? TONE.bad : x && summaryHead[i] === "Late" ? TONE.warn : "text-white"}`}>{x}</td>)}</tr>)}</tbody></table>
          </div>
          {quiet.map((q) => <p key={q} className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">{q}</p>)}
          {tables.map(([title, hint, rows, empty]) => (
            <section key={title} data-section={title} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap items-baseline gap-x-3"><h2 className={`text-sm font-semibold ${title !== "All bibs" && rows.length ? "text-red-400" : "text-gray-300"}`}>{title} ({rows.length})</h2><span className="text-xs text-gray-600">{hint}</span></div>
              {rows.length === 0 ? <p className="px-4 pb-4 text-sm text-gray-500">{empty}</p> : (
                <div className="overflow-x-auto"><table className="w-full text-xs text-left tabular-nums">
                  <thead><tr>{columns.map(([h]) => <th key={h} className="px-2.5 py-2 font-normal text-gray-500 whitespace-nowrap">{h}</th>)}</tr></thead>
                  <tbody>{rows.map((row) => (
                    <tr key={row.id} data-bib={row.bib} className="border-t border-gray-800/60 align-top text-gray-300">
                      {columns.map(([h, k]) => <td key={h} className={`px-2.5 py-2 ${{ status: "min-w-[10rem]", last: "min-w-[7rem]", next: "min-w-[7rem]", name: "min-w-[7rem]" }[k] || "whitespace-nowrap"}`}>
                        {k === "bib" ? <b className="font-mono text-sm text-cyan-400">{row.bib}</b> : k === "race" ? <RaceTag race={row.race} races={races} />
                          : k === "status" ? <><span className={TONE[row.tone] || ""}>{row.status}</span>{row.notes.map((n) => <span key={n} className="block text-gray-500">{n}</span>)}</> : cell(row, k)}
                      </td>)}
                    </tr>))}</tbody>
                </table></div>)}
            </section>))}
          <p className="text-xs text-gray-600 text-center">{SAY}</p>
        </>}
      </div>
    </div>
  );
}
