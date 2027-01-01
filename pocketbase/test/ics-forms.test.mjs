// The ICS forms: the app's and the server's file are the same, and every form can be made. Run: node pocketbase/test/ics-forms.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ICS, icsForm, paperDocument } from "../../app/src/lib/icsForms.js";

const text = (p) => readFileSync(new URL(p, import.meta.url), "utf8").trimEnd().split("\n"), app = text("../../app/src/lib/icsForms.js"), server = text("../pb_hooks/lib/icsForms.js");
assert.equal(app.slice(0, -1).join("\n"), server.slice(0, -1).join("\n"), "app/src/lib/icsForms.js and pocketbase/pb_hooks/lib/icsForms.js differ: change both");
assert.equal(app.at(-1).replace("export ", ""), server.at(-1).replace("module.exports = ", ""));

const f = { at: (x) => `at ${x}`, full: () => "Apr 3, 2027 18:30", zone: "MST" }, none = { event: { name: "Made-up Run" }, aide_stations: [], assignments: [], operators: [], frequencies: [], resource_requests: [], participants: [], messages: [], bulletins: [] };
const all = { ...none, event: { name: "Made-up Run", discussion: "<p>Storm at noon</p>", conops_comms: "<p>Net at 7</p>", net_control_callsign: "TEST100" },
  aide_stations: [{ name: "Gap", station_id: "AS-2", sort_order: 1, primary_frequency_id: "f1" }, { name: "Start", station_id: "AS-1", sort_order: 0, status: "Closed" }],
  assignments: [{ operator_callsign: "TEST101", station_name: "Gap", role: "Station Operator", start_time: "A", end_time: "B" }], operators: [{ callsign: "TEST101", full_name: "Sam Lee", phone: "555-0100", certifications: ["ICS-100"] }],
  frequencies: [{ id: "f1", name: "Primary Net", frequency_mhz: 462.675 }], resource_requests: [{ item: "Water", created_date: "1", status: "Pending", station_name: "Gap", quantity: 2, unit: "boxes" }, { item: "Old request", status: "Fulfilled" }],
  participants: [{ bib_number: "10" }, { bib_number: "9", runner_name: "Al Roe" }], messages: [{ content: "second", created_date: "2" }, { content: "first", created_date: "1", from_callsign: "TEST101", acknowledged: true }], bulletins: [{ subject: "Storm watch", message: "<p>Wind above 7000 feet</p>", created_date: "2" }, { subject: "Road closed", created_date: "1", date: "4/3/2027", time: "18:30", priority: "Priority" }] };
for (const x of ICS) for (const d of [none, all]) {
  const pages = icsForm(x.id, d, f), html = pages.join("");
  assert.equal(pages.length, x.id === "ICS213" && d === all ? 2 : 1);
  assert.ok(pages.every((s) => s.startsWith("<section") && s.endsWith("</section>")) && html.includes(`<h1>${x.name}</h1>`), x.id);
  assert.ok(!/undefined|null|NaN/.test(html), `${x.id}: ${html.match(/.{40}(undefined|null|NaN).{20}/)?.[0]}`);
  for (const head of html.match(/<thead>.*?<\/thead>/gs) || []) assert.equal([...head.matchAll(/width:(\d+)%/g)].reduce((n, m) => n + Number(m[1]), 0), 100, `${x.id}: column widths ${head}`);
}
const has = (id, ...words) => { const html = icsForm(id, all, f).join(""); let at = -1; for (const w of words) { const i = html.indexOf(w, at + 1); assert.ok(i > at, `${id}: ${w}`); at = i; } return html; };
assert.ok(!has("ICS201", "Storm at noon", "Start", "Gap", "Primary Net", "Sam Lee", "Water", "2 boxes", "Al Roe", "<b>10</b>").includes("Old request"));
has("ICS204", "TEST101", "Sam Lee", "at A to at B"); has("ICS205A", "462.6750", "555-0100", "ICS-100", "Net at 7"); has("ICS213RR", "(1)", "Water"); has("ICS309", "(2)", "first", "Yes", "second"); has("ICS213", "4/3/2027 18:30", "Priority", "Road closed", "No text", "Storm watch", "Wind above");
assert.ok(icsForm("ICS204", all, f, "Sent by X")[0].includes("Sent by X")); assert.ok(paperDocument("T", "x").endsWith("<body>x</body></html>"));
console.log("ics forms: ALL PASSED");
