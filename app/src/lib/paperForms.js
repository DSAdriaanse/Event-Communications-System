// Blank forms for pen and paper, with everything ECS knows about the event and the station printed on them already.
// The relay form has the same parts, order and words as pages/BulkEntry.jsx, where net control types it in.
import { formatEventDate, formatEventDateTime, formatEventTime, getTzAbbr } from "@/lib/eventTime";
import { COPYRIGHT } from "@/lib/copyright";
import { ICS, icsForm, paperDocument } from "@/lib/icsForms";
import { cleanRich, escapeDeep, escapeHtml as e, eventForPrint } from "@/lib/safeHtml";

const cells = (n) => "<td></td>".repeat(n);
const rows = (n, html) => `<tr>${html}</tr>`.repeat(n);
const table = (heads, body) => `<table><thead><tr>${heads.map(([h, w]) => `<th style="width:${w}">${h}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;
const pick = (...names) => `<td class="pick">${names.join(" &nbsp; ")}</td>`;
const two = (html) => `<div class="two">${html}${html}</div>`;

const REQUEST_HEADS = [["Type (water, food, medical, SAG ...)", "20%"], ["What do they need?", "36%"], ["Priority", "20%"], ["Time", "8%"], ["Notes", "16%"]];
const requests = (n) => table(REQUEST_HEADS, rows(n, `${cells(2)}${pick("Routine", "Urgent")}${cells(2)}`));
const bibs = (n, inOut) => two(table([["Entry", "44%"], ["Bib", "20%"], ["Time", "18%"], ["Comment", "18%"]], rows(n, `${pick(...(inOut ? ["In", "Out"] : ["Seen"]), "DNF", "DNS", "Fin")}${cells(3)}`)));
const messages = (n) => table([["Message", "90%"], ["Time", "10%"]], rows(n, cells(2)));
const EMERGENCY = "<b>Emergency? Use the radio now, do not fill this in first.</b>";
const given = `<table class="top end"><tr><td><small>Given to net control at (time)</small></td><td><small>Received by (callsign)</small></td><td class="code"><small>Confirmation code, read back by net control</small></td></tr></table>`;

export const FORMS = [
  { id: "relay", name: "Station Relay Form", about: "Everything to read to net control when a station has no connection. Matches Station Data Entry. 10 requests, 20 bibs, 3 messages.",
    body: ({ inOut }) => `<p class="how">${EMERGENCY} Circle the entry. Read from the top; net control enters it in this order and reads back a confirmation code. Write that at the bottom: then this form is done.</p><h2>1. Requests</h2>${requests(10)}<h2>2. Bibs</h2>${bibs(10, inOut)}<h2>3. Messages</h2>${messages(3)}${given}` },
  { id: "bibs", name: "Bib Log", about: "Only bibs, for busy stations or as a backup next to the phone. 52 to a page.",
    body: ({ inOut }) => `<p class="how">${EMERGENCY} Write the time it happened. Circle the entry.</p>${bibs(26, inOut)}${given}` },
  { id: "requests", name: "Resource Requests", about: "Only requests. 25 to a page.",
    body: () => `<p class="how">${EMERGENCY}</p>${requests(25)}${given}` },
  { id: "log", name: "Radio Log", about: "Messages sent and received, for the operator. 27 to a page.",
    body: () => `<p class="how">Emergency and priority traffic first. Write who called whom.</p>${table([["Time", "9%"], ["From", "15%"], ["To", "15%"], ["Message", "49%"], ["Priority", "12%"]], rows(27, cells(5)))}` },
  { id: "outage", name: "When the connection is gone", about: "What a station and net control do when the internet or the server is gone. One page, to keep with the radio.",
    body: () => `<h2>At the station</h2><ol><li>A short drop: go on. ECS keeps your entries on the device and sends them later.</li><li>Net control says it is <b>local</b>: press <b>Work offline</b>, or go on with the Station Relay Form on paper.</li><li>Read your sheet to net control by radio, from the top, with its code. Write down the confirmation code that is read back.</li><li>Repeat what you entered after the time that net control says: net control does not have that.</li><li>Keep the device on, and do not sign out. It has your own entries.</li><li>Net control says <b>go back online</b>: press <b>Go online</b>. Your entries are sent by themselves. Do not enter them again.</li></ol><p class="how">${EMERGENCY}</p>
      <h2>At net control, with a backup server</h2><ol><li>A short drop, about 10 minutes: wait.</li><li>Open the address of the backup server on the local network, sign in with the event&apos;s PIN, and press <b>Go local</b>.</li><li>Say: &quot;All stations, net control is local. Work offline and relay by radio. Repeat what you entered after ____.&quot;</li><li>Enter what you hear on Station Data Entry, with the code of the sheet, and read the confirmation code back.</li><li>Work on one server only.</li><li>The main server is back, and stays back: press <b>Go back</b>, and answer what it asks. Then say: &quot;All stations, net control is back. Go online.&quot;</li></ol>
      <h2>At net control, without one</h2><ol><li>Press <b>Work offline</b>, and say: &quot;All stations, work offline and relay by radio.&quot;</li><li>Write what you hear on paper: Station Relay Forms and Radio Log. Enter it when ECS is back.</li></ol>
      <table class="top"><tr><td style="width:60%"><small>Address of the backup server</small></td><td><small>Who decides to go local</small></td></tr></table>` },
];

const freq = (f) => (f ? [f.name, f.frequency_mhz && `${f.frequency_mhz} MHz`, f.repeater_offset && f.repeater_offset !== "0" && `offset ${f.repeater_offset}`, f.tone && `tone ${f.tone}`].filter(Boolean).join(", ") : "");

/** What is known about the event, and about the station if there is one: [[label, text]]. Only what is filled in. */
export function headerFacts({ event, station, frequencies = [], races = [], stops = [] }) {
  const tz = event.timezone || "America/Phoenix", day = (x) => (x ? formatEventDate(x, tz) : "");
  const from = day(event.start_datetime), to = day(event.end_datetime), find = (id) => frequencies.find((f) => f.id === id);
  const primary = freq(find(station?.primary_frequency_id) || (station ? null : frequencies.find((f) => f.use === "Primary Net"))), backup = freq(find(station?.backup_frequency_id));
  const visits = station ? races.map((r) => {
    const own = stops.filter((s) => s.race_id === r.id && s.station_id === station.id).sort((a, b) => a.position - b.position);
    return own.length ? `${r.label || r.name} ${own.map((s) => `mile ${s.mile}${s.cutoff ? `, closes ${formatEventDateTime(s.cutoff, tz, false)}` : ""}`).join(" and ")}` : "";
  }).filter(Boolean).join("; ") : "";
  return [
    ["Incident", event.incident_name && event.incident_name !== event.name ? event.incident_name : ""],
    ["Where", event.location], ["Dates", from && to && from !== to ? `${from} to ${to}` : from],
    ["Net control", event.net_control_callsign], [station ? "Primary" : "Net", primary], ["Backup", backup], ["Course", visits],
    ["Times", `24-hour, ${getTzAbbr(tz, event.start_datetime ? new Date(event.start_datetime) : new Date())}`],
  ].filter(([, v]) => v);
}

function page(form, ctx) {
  const { event, station } = ctx;
  return `<section>
    <header><h1>${form.name}</h1><b>${e(event.name)}</b></header>
    <p class="facts">${headerFacts(ctx).map(([k, v]) => `<span>${k}: <b>${e(v)}</b></span>`).join(" ")}</p>
    <table class="top"><tr><td style="width:30%"><small>Station</small>${station ? `<b>${e([station.station_id, station.name].filter(Boolean).join(" - "))}</b>` : ""}</td><td><small>Date</small></td><td><small>Written by</small></td><td><small>${form.id === "log" ? "Operator" : "Read by"} (callsign)</small></td><td style="width:10%"><small>Sheet</small></td></tr></table>
    ${form.body(ctx)}
  </section>`;
}

/** The ICS forms of an event. data: its records by collection. */
export function icsPages(event, data, ids) {
  const tz = event.timezone || "America/Phoenix", at = (x) => formatEventDateTime(x, tz, false);
  const full = (x) => `${formatEventDate(x, tz)} ${formatEventTime(x, tz, false)}`;
  const d = { ...escapeDeep(data), messages: escapeDeep((data.event_logs || []).filter((m) => m.type === "communication")), bulletins: (data.bulletins || []).map((b) => ({ ...escapeDeep(b), message: cleanRich(b.message) })), event: eventForPrint(event) };
  return ICS.filter((f) => ids.includes(f.id)).flatMap((f) => icsForm(f.id, d, { at, full, zone: getTzAbbr(tz, new Date()) }));
}

/** One document: for each station (null = no station), each of the chosen forms, so many copies. Then the ICS forms (ics: their ids), once. */
export function paperForms({ event, stations, forms, copies = 1, inOut, frequencies, races, stops, ics = [], data }) {
  const chosen = FORMS.filter((f) => forms.includes(f.id));
  const pages = stations.flatMap((station) => chosen.flatMap((f) => Array(copies).fill(page(f, { event, station, inOut, frequencies, races, stops }))));
  if (ics.length) pages.push(...icsPages(event, data, ics));
  // the line at the end of every page; openPrint puts it on the last one
  return paperDocument(`${e(event.name)} forms`, `${pages.map((p, i) => (i < pages.length - 1 ? p.replace(/<\/section>$/, () => `<div class="copy">${COPYRIGHT}</div></section>`) : p)).join("")}`);
}

/** Bulletins on ICS 213, one to a page, the oldest first. */
export const bulletinsPaper = (event, list) => paperDocument(`ICS 213 ${e(list.length === 1 ? list[0].subject : event.name)}`, icsPages(event, { bulletins: list }, ["ICS213"]).join(""));
/** When it was issued: as it was filled in, which is also on the form. */
export const bulletinTime = (b, tz) => [b.date, b.time].filter(Boolean).join(" ") || formatEventDateTime(b.created_date, tz, false);
/** Which bulletins were issued, without their text. */
export function bulletinList(event, list) {
  const tz = event.timezone || "America/Phoenix", now = new Date().toISOString(), rows = [...list].sort((a, b) => (a.created_date < b.created_date ? -1 : 1));
  return paperDocument(`${e(event.name)} bulletins`, `<section class="ics"><header><h1>Bulletins</h1><b>${e(event.name)}</b></header>
    <p class="how">${rows.length} issued. As of ${formatEventDate(now, tz)} ${formatEventTime(now, tz)}. The text of each is on its ICS 213.</p>
    ${table([["No.", "7%"], ["Issued", "15%"], ["Priority", "10%"], ["From", "16%"], ["To", "15%"], ["Subject", "25%"], ["Approved by", "12%"]], rows.map((b) => `<tr>${[b.message_number, bulletinTime(b, tz), b.priority || "Routine", b.from_name, b.to || "All Operators", b.subject, b.approved_by].map((x) => `<td>${e(x || "")}</td>`).join("")}</tr>`).join(""))}</section>`);
}
