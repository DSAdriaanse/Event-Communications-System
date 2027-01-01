// The ICS forms, filled in from the event, in the look of the paper forms. This file is in the repository twice, for the app
// (app/src/lib/icsForms.js) and for the server, which mails and links the same forms (pocketbase/pb_hooks/lib/icsForms.js). Only the last
// line differs; pocketbase/test/ics-forms.test.mjs compares them.
// EVERY STRING THAT COMES IN HERE IS ALREADY ESCAPED (escapeDeep), and event.discussion, event.conops_comms and the message of a bulletin are
// cleaned HTML.
// f: { at(iso): "Apr 3 18:30", full(iso): the same with the year, zone: "MST" }, on the event's clock.

/** For all paper forms. */
const PAPER_CSS = `
  @page { size: letter portrait; margin: 9mm 10mm; } * { box-sizing: border-box; } body { font: 9pt Arial, sans-serif; color: #000; background: #fff; margin: 10mm; }
  section { break-after: page; } section:last-of-type { break-after: auto; } @media screen { section + section { margin-top: 12mm; padding-top: 12mm; border-top: 2px dashed #bbb; } }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 8mm; } h1 { font-size: 14pt; margin: 0; white-space: nowrap; } h2 { font-size: 10pt; margin: 6px 0 2px; } p.how { margin: 4px 0 3px; font-size: 8pt; }
  .facts { margin: 3px 0 0; font-size: 7.5pt; line-height: 1.35; max-height: 10.5mm; overflow: hidden; } .facts span { margin-right: 10px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; } th, td { border: 1px solid #444; padding: 1px 4px; text-align: left; vertical-align: middle; } td { height: 7.3mm; } th { background: #e8e8e8; font-size: 7.5pt; }
  .top { margin-top: 4px; } .top td { height: 10mm; vertical-align: top; overflow: hidden; } .top small { display: block; color: #555; font-size: 7pt; } .end { margin-top: 6px; } .end td.code { border: 2.5px solid #000; width: 40%; } .copy { margin-top: 8px; text-align: center; font-size: 8pt; color: #888; } .pick { font-size: 8pt; white-space: nowrap; } .two { display: flex; gap: 4mm; }
  .ics h2 { margin-top: 9px; break-after: avoid; } .ics td { height: 5.2mm; font-size: 8.5pt; overflow-wrap: anywhere; } .ics .top td { height: 9mm; } .ics tr { break-inside: avoid; } .ics .none { margin: 2px 0; color: #555; } .ics .gone td { color: #777; }
  .text { border: 1px solid #444; padding: 3px 6px; font-size: 9pt; line-height: 1.4; overflow-wrap: anywhere; } .text table { table-layout: auto; } .text img { max-width: 100%; }
  @media print { body { margin: 0; } }`;

const icsTable = (heads, rows, none) => (rows.length
  ? `<table><thead><tr>${heads.map(([h, w]) => `<th style="width:${w}%">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr${r.gone ? ' class="gone"' : ""}>${(r.cells || r).map((c) => `<td>${c || c === 0 ? c : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>`
  : `<p class="none">${none}</p>`);
const boxes = (list, end) => `<table class="top${end ? " end" : ""}"><tr>${list.map(([label, value, w]) => `<td${w ? ` style="width:${w}%"` : ""}><small>${label}</small>${value ? `<b>${value}</b>` : ""}</td>`).join("")}</tr></table>`;
const richText = (html, none) => (html ? `<div class="text">${html}</div>` : `<p class="none">${none}</p>`);
const inOrder = (list) => [...list].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
const byText = (key) => (a, b) => String(a[key] || "").localeCompare(String(b[key] || ""));
const byBib = (a, b) => (parseInt(a.bib_number, 10) || 0) - (parseInt(b.bib_number, 10) || 0) || byText("bib_number")(a, b);
const oldest = (list) => [...list].sort((a, b) => (String(a.created_date) < String(b.created_date) ? -1 : 1));
const amount = (r) => (r.quantity ? `${r.quantity}${r.unit ? ` ${r.unit}` : ""}` : "");
const mhz = (x) => (Number(x) ? Number(x).toFixed(4) : "");
const from = (m) => [m.from_callsign, m.from_station].filter(Boolean).join(" / ");
const channel = (list, id) => { const x = id && list.find((q) => q.id === id); return x ? x.name : ""; };
const person = (list, callsign) => list.find((o) => o.callsign === callsign) || {};

const ICS = [
  { id: "ICS201", name: "ICS 201 Incident Briefing", about: "Briefing, stations, assignments, open requests, and where every bib is now", mail: true,
    body: (d, f) => {
      const open = d.resource_requests.filter((r) => !["Fulfilled", "Cancelled"].includes(r.status)), bibs = [...d.participants].sort(byBib);
      return `<h2>1. Situation and safety</h2>${richText(d.event.discussion, "No briefing yet.")}
      <h2>2. Stations</h2>${icsTable([["ID", 9], ["Name", 31], ["Type", 16], ["Status", 12], ["Primary", 16], ["Backup", 16]], inOrder(d.aide_stations).map((s) => ({ gone: s.status === "Closed", cells: [`<b>${s.station_id || ""}</b>`, s.name, s.type, s.status, channel(d.frequencies, s.primary_frequency_id), channel(d.frequencies, s.backup_frequency_id)] })), "No stations.")}
      <h2>3. Assignments</h2>${icsTable([["Callsign", 14], ["Name", 25], ["Station", 27], ["Role", 21], ["Status", 13]], [...d.assignments].sort(byText("operator_callsign")).map((a) => ({ gone: ["Completed", "Cancelled"].includes(a.status), cells: [`<b>${a.operator_callsign || ""}</b>`, person(d.operators, a.operator_callsign).full_name, a.station_name, a.role, a.status] })), "No assignments.")}
      <h2>4. Open resource requests (${open.length})</h2>${icsTable([["Station", 21], ["Type", 11], ["Item", 30], ["Quantity", 10], ["Priority", 9], ["Status", 9], ["By", 10]], open.sort(byText("station_name")).map((r) => [r.station_name, r.type, r.item, amount(r), r.priority, r.status, r.requested_by]), "None open.")}
      <h2>5. Bibs (${bibs.length})</h2>${icsTable([["Bib", 9], ["Name", 31], ["Status", 14], ["Last seen at", 30], ["Time", 16]], bibs.map((p) => [`<b>${p.bib_number}</b>`, p.runner_name, p.status || "Active", p.current_location_name, p.last_update_date ? f.at(p.last_update_date) : ""]), "No bibs.")}`;
    } },
  { id: "ICS204", name: "ICS 204 Assignment List", about: "Who is where, in which role, and when", mail: true,
    body: (d, f) => `<h2>Assignments</h2>${icsTable([["Callsign", 12], ["Name", 18], ["License", 12], ["Station", 18], ["Role", 14], ["Status", 9], ["Time", 17]], [...d.assignments].sort(byText("operator_callsign")).map((a) => ({ gone: ["Completed", "Cancelled"].includes(a.status), cells: [`<b>${a.operator_callsign || ""}</b>`, person(d.operators, a.operator_callsign).full_name, person(d.operators, a.operator_callsign).license_class, `${a.station_name || ""}${a.notes ? `<br><small>${a.notes}</small>` : ""}`, a.role, a.status, [a.start_time && f.at(a.start_time), a.end_time && `to ${f.at(a.end_time)}`].filter(Boolean).join(" ")] })), "No assignments.")}` },
  { id: "ICS205A", name: "ICS 205A Communications List", about: "Frequencies, the channels of each station, operators with phone and e-mail, and the radio operations plan", mail: true,
    body: (d) => `<h2>1. Frequencies</h2>${icsTable([["Channel", 22], ["MHz", 11], ["Tone", 9], ["Offset", 9], ["Mode", 9], ["Use", 14], ["Remarks", 26]], inOrder(d.frequencies).map((x) => [`<b>${x.name}</b>`, mhz(x.frequency_mhz), x.tone, x.repeater_offset || "Simplex", x.mode, x.use, x.remarks || x.notes]), "No frequencies.")}
      <h2>2. Channels by station</h2>${icsTable([["ID", 10], ["Station", 40], ["Primary", 25], ["Backup", 25]], inOrder(d.aide_stations).map((s) => [`<b>${s.station_id || ""}</b>`, s.name, channel(d.frequencies, s.primary_frequency_id), channel(d.frequencies, s.backup_frequency_id)]), "No stations.")}
      <h2>3. Operators</h2>${icsTable([["Callsign", 12], ["Name", 21], ["License", 13], ["Phone", 14], ["E-mail", 23], ["Certifications", 17]], [...d.operators].sort(byText("callsign")).map((o) => [`<b>${o.callsign}</b>`, o.full_name, o.license_class, o.phone, o.email, (o.certifications || []).join(", ")]), "No operators.")}
      <h2>4. Radio operations plan</h2>${richText(d.event.conops_comms, "No plan yet.")}` },
  { id: "ICS213", name: "ICS 213 General Message", about: "Every bulletin that was issued, one to a page", each: (d) => oldest(d.bulletins),
    body: (d, f, b) => (b ? `${boxes([["To", b.to || "All Operators", 34], ["From", b.from_name, 26], ["Date and time", [b.date, b.time].filter(Boolean).join(" ") || (b.created_date ? f.full(b.created_date) : ""), 20], ["Number", b.message_number, 10], ["Priority", b.priority || "Routine", 10]])}
      ${b.withdrawn_at || b.replaced_by ? `<h2>${b.replaced_by ? "REPLACED by a newer bulletin" : "WITHDRAWN"}${b.withdrawn_at ? `, ${f.full(b.withdrawn_at)}` : ""}${b.withdrawn_why ? `: ${b.withdrawn_why}` : ""}</h2>` : ""}<h2>Subject: ${b.subject || ""}</h2>${richText(b.message, "No text.")}${boxes([["Approved by", b.approved_by, 40], ["Reply", b.reply, 60]])}` : '<p class="none">No bulletins were issued.</p>') },
  { id: "ICS213RR", name: "ICS 213RR Resource Requests", about: "Every open request, by station",
    body: (d, f) => { const open = d.resource_requests.filter((r) => !["Fulfilled", "Cancelled"].includes(r.status)).sort(byText("station_name"));
      return `<h2>Open requests (${open.length})</h2>${icsTable([["Station", 17], ["Opened", 12], ["Type", 10], ["Item and notes", 24], ["Quantity", 9], ["Priority", 9], ["Status", 9], ["By", 10]], open.map((r) => [`<b>${r.station_name || ""}</b>`, f.at(r.made_at || r.created_date), r.type, `${r.item || ""}${r.notes ? `<br><small>${r.notes}</small>` : ""}`, amount(r), r.priority, r.status, r.requested_by]), "None open.")}`; } },
  { id: "ICS309", name: "ICS 309 Communications Log", about: "All radio messages in order",
    body: (d, f) => `<h2>Messages (${d.messages.length})</h2>${icsTable([["Time", 13], ["From", 19], ["To", 15], ["Message", 38], ["Priority", 10], ["ACK", 5]], oldest(d.messages).map((m) => [f.at(m.created_date), from(m), m.to_station, m.content, m.priority, m.acknowledged ? "Yes" : ""]), "No messages.")}` },
];

/**
 * One form as [section], more for a form with a page for each. d: { event, aide_stations, assignments, operators, frequencies,
 * resource_requests, participants, messages, bulletins }. note: a line at the top.
 */
function icsForm(id, d, f, note) {
  const form = ICS.find((x) => x.id === id), ev = d.event, start = ev.start_datetime ? f.full(ev.start_datetime) : "", end = ev.end_datetime ? f.at(ev.end_datetime) : "", each = form.each ? form.each(d) : [];
  return (each.length ? each : [null]).map((one) => `<section class="ics"><header><h1>${form.name}</h1><b>${ev.name || ""}</b></header>${note ? `<p class="how">${note}</p>` : ""}
    ${boxes([["Incident", ev.incident_name || ev.name, 23], ["Where", ev.location, 24], ["Operational period", start && end ? `${start} to ${end}` : start, 26], ["Net control", ev.net_control_callsign, 11], [`As of (${f.zone})`, f.full(new Date().toISOString()), 16]])}
    ${form.body(d, f, one)}
    ${boxes([["Prepared by (name and callsign)", "", 40], ["Signature", "", 36], ["Date and time", "", 24]], true)}</section>`);
}
// not as a named page: what follows the last form would then start a page of its own
const NUMBERS = '@page { @bottom-right { content: "Page " counter(page); font: 7.5pt Arial, sans-serif; color: #555; } }';
/** A whole page with these sections. */
const paperDocument = (title, sections) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>${PAPER_CSS}${sections.includes('class="ics') ? NUMBERS : ""}</style></head><body>${sections}</body></html>`;

module.exports = { PAPER_CSS, ICS, icsForm, paperDocument };
