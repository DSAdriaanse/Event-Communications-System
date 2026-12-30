// The paper that goes with Bulk Entry: a volunteer without a connection writes it, the radio operator reads it out, and net control
// types it in. Same parts, same order, same words as pages/BulkEntry.jsx.
import { escapeHtml as e } from "@/lib/safeHtml";

const table = (cls, heads, rows) => `<table class="${cls}"><thead><tr>${heads.map(([h, w]) => `<th style="width:${w}">${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
const lines = (n, cells) => `<tr>${cells}</tr>`.repeat(n);
const pick = (...names) => `<td class="pick">${names.join(" &nbsp; ")}</td>`;

function page(event, station, inOut) {
  const kinds = inOut ? ["In", "Out", "DNF", "DNS", "Fin"] : ["Seen", "DNF", "DNS", "Fin"];
  const bibs = table("bibs", [["Entry", "44%"], ["Bib", "20%"], ["Time", "18%"], ["Comment", "18%"]], lines(10, `${pick(...kinds)}<td></td><td></td><td></td>`));
  return `<section>
    <header><h1>Station Relay Form</h1><div>${e(event?.name)}</div></header>
    <table class="top"><tr><td><small>Station</small>${station ? `<b>${e(station.name)}</b>` : ""}</td><td><small>Date</small></td><td><small>Written by</small></td><td><small>Read by (callsign)</small></td><td><small>Sheet</small></td></tr></table>
    <p class="how"><b>Emergency? Use the radio now, do not fill this in first.</b> 24-hour time, when it happened. Circle the entry. Read from the top; net control enters it in this order.</p>
    <h2>1. Requests</h2>
    ${table("", [["Code", "8%"], ["Type (water, food, medical, SAG ...)", "20%"], ["What do they need?", "32%"], ["Priority", "20%"], ["Time", "8%"], ["Notes", "12%"]], lines(10, `<td></td><td></td><td></td>${pick("Routine", "Urgent")}<td></td><td></td>`))}
    <h2>2. Bibs</h2>
    <div class="two">${bibs}${bibs}</div>
    <h2>3. Messages</h2>
    ${table("", [["Message", "90%"], ["Time", "10%"]], lines(3, "<td></td><td></td>"))}
    <table class="top end"><tr><td><small>Given to net control at (time)</small></td><td><small>Received by (callsign)</small></td></tr></table>
  </section>`;
}

/** Blank forms: one page for each station given, or one page without a station. */
export const relayForms = (event, stations, inOut) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Station Relay Form</title><style>
  @page { size: letter portrait; margin: 10mm; } * { box-sizing: border-box; } body { font: 9pt Arial, sans-serif; color: #000; margin: 10mm; }
  section { page-break-after: always; break-after: page; } section:last-of-type { page-break-after: auto; break-after: auto; }
  header { display: flex; justify-content: space-between; align-items: baseline; } h1 { font-size: 15pt; margin: 0; } h2 { font-size: 10.5pt; margin: 9px 0 3px; } p.how { margin: 5px 0 0; font-size: 8.5pt; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; } th, td { border: 1px solid #444; padding: 2px 4px; text-align: left; vertical-align: middle; } td { height: 7.4mm; } th { background: #e8e8e8; font-size: 7.5pt; }
  .top { margin-top: 5px; } .top td { height: 10.5mm; vertical-align: top; } .top small { display: block; color: #555; font-size: 7pt; } .end { margin-top: 9px; } .pick { font-size: 8pt; white-space: nowrap; } .two { display: flex; gap: 4mm; }
  @media print { body { margin: 0; } }</style></head><body>${(stations.length ? stations : [null]).map((s) => page(event, s, inOut)).join("")}</body></html>`;
