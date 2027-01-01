// A made-up event with something in every collection that belongs to an event, for the tests of the file and of the report.
const B = process.env.PB_URL, rec = (c, id = "") => `/api/collections/${c}/records${id && "/" + id}`;
export const call = async (m, p, t, b) => {
  const form = b instanceof FormData, r = await fetch(B + p, { method: m, headers: { ...(b && !form ? { "content-type": "application/json" } : {}), ...(t ? { authorization: t, "x-ecs-callsign": "TEST105" } : {}) }, body: form ? b : b ? JSON.stringify(b) : undefined });
  const x = await r.text(); let j = null; try { j = JSON.parse(x); } catch { /* html */ }
  return { s: r.status, j, x, h: r.headers };
};
export const cid = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function sessions() {
  await call("GET", "/api/ecs/public-events");
  const admin = (await call("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
  const su = (await call("POST", "/api/collections/_superusers/auth-with-password", null, { identity: process.env.PB_SUPERUSER_EMAIL, password: process.env.PB_SUPERUSER_PASSWORD })).j.token;
  return { admin, su };
}
export async function fullEvent({ admin, su }) {
  const must = (r, what) => { if (r.s > 299) throw new Error(`${what}: ${r.s} ${r.x.slice(0, 300)}`); return r.j; };
  const add = async (c, b, t = admin) => must(await call("POST", rec(c), t, b), c), post = async (p, b) => must(await call("POST", p, admin, b), p);
  const now = Date.now(), ago = (m) => new Date(now - m * 60e3).toISOString();
  const ev = await add("events", { name: "Everything Run", incident_name: "ER-27", new_pin: "7391", status: "Active", timezone: "America/Phoenix", location: "Made-up Canyon", net_control_callsign: "TEST100", start_datetime: ago(600), end_datetime: ago(-600), notes: "Event note", discussion: "<p>Briefing text</p>", conops_comms: "<p>Radio plan text</p>", documents_url: "https://example.invalid/docs", tracking: "InOut", nco_needs_ack: true, offline_paper_min: 20, offline_radio_min: 70, module_access: { Discussion: { nco: "modify", operator: "modify", crew: "read" } } });
  const E = { event_id: ev.id };
  const f1 = await add("frequencies", { ...E, name: "Main net", frequency_mhz: 462.675, tone: "141.3", mode: "GMRS", use: "Primary Net", repeater_offset: "+5.0", remarks: "Frequency remark", notes: "Frequency note", sort_order: 0 }), f2 = await add("frequencies", { ...E, name: "Backup net", frequency_mhz: 146.52, sort_order: 1 });
  const st = [];
  for (const [i, n] of ["Startville", "Midway", "Endpoint"].entries()) st.push(await add("aide_stations", { ...E, name: n, station_id: `AS-${i + 1}`, type: "Aide Station", status: "Active", latitude: 33 + i, longitude: -111, address: `${i + 1} Trail Road`, start_datetime: ago(500), end_datetime: ago(-500), primary_frequency_id: f1.id, backup_frequency_id: f2.id, assets: ["Tent", "Generator"], notes: "Station note", sort_order: i, position_source: "Manual", tracking_identifier: "TEST-9", waypoint_name: `WP ${i + 1}` }));
  const op = await add("operators", { ...E, callsign: "TEST101", full_name: "Sam Lee", phone: "555-0101", email: "sam@example.invalid", license_class: "GMRS", certifications: ["ICS-100"], status: "Assigned", last_heard: ago(5), notes: "Operator note", latitude: 33.5, longitude: -111.5, position_source: "Manual", tracking_identifier: "TEST101-7", role: "Station Operator", default_mode: "operator" });
  await add("assignments", { ...E, operator_id: op.id, operator_callsign: "TEST101", station_id: st[1].id, station_name: "Midway", role: "Station Operator", start_time: ago(300), end_time: ago(-300), status: "Active", notes: "Assignment note" });
  const race = await add("races", { ...E, name: "Made-up 100", label: "MU100", color: "#22d3ee", start_time: ago(400), sort_order: 0, baseline_mph: 4, late_min: 44, station_max_min: 217, overdue_min: 66, check_min: 33, margin_pct: 7, fast_mph: 12, gate_mph: 3, finish_mph: 2.5, pace_source: "Own" });
  await post("/api/ecs/course", { raceId: race.id, stops: st.map((s, i) => ({ station_id: s.id, mile: i * 10, cutoff: ago(i === 1 ? 250 : -60 * (i + 1)) })) });
  await add("nco_tasks", { ...E, label: "Hourly check-in", description: "Task text", every_min: 60, offset_min: 5, since: ago(500), done_at: ago(30), done_by: "TEST100", done_slot: ago(35) });
  await add("nco_tasks", { ...E, label: "Shift change", times: "07:00,19:00", since: ago(500) });
  for (const b of ["11", "12", "13"]) await add("participants", { ...E, bib_number: b, runner_name: `Runner ${b}`, status: "Active", race_id: race.id, notes: `Bib note ${b}` });
  const see = (bib, type, i, m, x) => post("/api/ecs/sighting", { clientId: cid(), eventId: ev.id, bib, type, stationId: st[i].id, at: ago(m), callsign: "TEST101", ...x });
  await see("11", "In", 0, 390); await see("11", "Out", 0, 380, { comment: "Bib comment" }); await see("11", "In", 1, 200); await see("12", "In", 0, 390); await see("12", "DNF", 0, 100); await see("99", "Seen", 1, 90);
  const p12 = (await call("GET", `${rec("participants")}?filter=${encodeURIComponent(`event_id="${ev.id}" && bib_number="13"`)}`, admin)).j.items[0];
  await post("/api/ecs/check", { clientId: cid(), eventId: ev.id, participantId: p12.id, status: "Search started", comment: "Check text", mile: 4, callsign: "TEST100" });
  const log = await add("event_logs", { ...E, type: "communication", content: "Road <closed> at mile 4", from_callsign: "TEST101", from_station: "Midway", to_station: "ALL NET", priority: "Priority", message_type: "Alert", acknowledged: true, acknowledged_by: "TEST100" });
  await add("event_logs", { ...E, type: "note", content: "A shift note" });
  const req = await add("resource_requests", { ...E, type: "Water", item: "Water boxes", quantity: 3, unit: "box", status: "Pending", priority: "Urgent", requested_by: "TEST101", station_name: "Midway", notes: "Request note", made_at: ago(77) });
  await call("PATCH", rec("resource_requests", req.id), admin, { status: "Fulfilled", fulfilled_by: "TEST100", acknowledged: true, acknowledged_by: "TEST106" });
  await add("bulletins", { ...E, message_number: "3", to: "All stations", from_name: "Net Control", subject: "Storm watch", date: "4/3/2027", time: "18:30", priority: "Priority", message: "<p>Bulletin text</p>", approved_by: "TEST100", reply: "Bulletin reply", reply_by: "TEST101", sent_count: 2, event_log_id: log.id });
  const wrong = await add("bulletins", { ...E, message_number: "2", to: "All stations", from_name: "Net Control", subject: "Wrong one", priority: "Routine", message: "<p>Old text</p>" }), right = (await call("GET", `${rec("bulletins")}?filter=${encodeURIComponent(`event_id="${ev.id}" && message_number="3"`)}`, admin)).j.items[0];
  await call("PATCH", rec("bulletins", wrong.id), admin, { withdrawn_at: ago(30), withdrawn_by: "TEST100", withdrawn_why: "Wrong road", replaced_by: right.id });
  await post("/api/ecs/entry", { clientId: cid(), kind: "ack", eventId: ev.id, callsign: "TEST107", at: ago(20), data: { bulletinId: right.id, stationId: st[1].id, how: "device" } });
  await add("event_overlays", { ...E, name: "Course map", source_file: "course.gpx", color: "#ff0000", geojson: { type: "FeatureCollection", features: [{ type: "Feature", properties: { name: "Overlook" }, geometry: { type: "Point", coordinates: [-111.2, 33.3] } }, { type: "Feature", properties: { name: "Main track" }, geometry: { type: "LineString", coordinates: [[-111, 33], [-111.1, 33.1]] } }] } });
  const doc = new FormData(); doc.set("event_id", ev.id); doc.set("name", "Permit"); doc.set("description", "Document text"); doc.set("file_type", "text/plain"); doc.set("size_bytes", "12"); doc.set("file", new Blob([new Uint8Array([0, 255, 10, 80, 101, 114, 109, 105, 116, 200, 201, 202])]), "permit.bin");
  must(await call("POST", rec("event_documents"), su, doc), "event_documents");
  // what came by radio, an answer to it, and what does not agree with it
  await post("/api/ecs/station-here", { eventId: ev.id, stationId: st[1].id, callsign: "TEST101", drops: 1 });
  await post("/api/ecs/relay-prefix", { eventId: ev.id, stationId: st[1].id, device: `test-${cid()}` });
  const E2 = (c, b) => add(c, { ...E, ...b }, su);
  await E2("relay_forms", { code: "417", sheet: "02-A1", client_id: cid(), station_name: "Midway", read_by: "TEST101", entered_by: "TEST100", at: ago(50), summary: "2 bibs", missing: "", have: 1 });
  await E2("arrivals", { kind: "bib", client_id: cid(), via: "radio", sheet: "02-A1", form: "417", key: "In|x|11", at: ago(60), data: { bib: "11", type: "In", station: st[1].id }, record_id: "", last: true });
  await E2("reviews", { kind: "bib", reason: "time", station_name: "Midway", sheet: "02-A1", form: "417", mine: { bib: "11", type: "In", at: ago(60) }, theirs: { bib: "11", type: "In", at: ago(70) }, at: ago(40), decision: "mine", decided_by: "TEST100", decided_at: ago(39) });
  await post("/api/ecs/station-update", { eventId: ev.id, stationId: st[1].id, base: 0, callsign: "TEST100", lines: [{ n: 1, text: "MSG 31DEC 1420 PRIORITY | Net Control | Update text" }], state: { MSG: ["x"], due: { 11: 0 } } });
  return { ev, st, race };
}
