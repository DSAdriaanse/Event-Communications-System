// Everything about an event that a person can read, as sections of plain text. The report "Everything" prints them. Ids, keys and what ECS
// keeps only for itself are not in it: NOT_PRINTED says what and why. pocketbase/test/everything.smoke.mjs fails when a field is neither.

const SAVED = "when and by whom the record was saved, not what it says", ID = "an id; the name is printed", SELF = "ECS keeps it for itself", MAP = "a color or shape on the map";
const COMMON = { id: ID, event_id: ID, created_date: SAVED, updated_date: SAVED, created_by: SAVED };
const NOT_PRINTED = {
  events: { id: ID, created_date: SAVED, updated_date: SAVED, created_by: SAVED, pin: "a secret", report_key: "a secret", ai_key: "a secret", date: "from before there was a start and an end; printed when these are empty", disabled_modules: "how the screens are arranged", module_access: "how the screens are arranged", backup: "a setting of this server", backup_primary: "a setting of this server", notify: "who is e-mailed and texted, set under Events" },
  aide_stations: { ...COMMON, primary_frequency_id: ID, backup_frequency_id: ID, sort_order: "the order of the list" },
  frequencies: { ...COMMON, sort_order: "the order of the list" },
  operators: COMMON,
  assignments: { ...COMMON, operator_id: ID, station_id: ID },
  races: { ...COMMON, color: MAP, sort_order: "the order of the list" },
  race_stops: { ...COMMON, race_id: ID, station_id: ID },
  nco_tasks: { ...COMMON, offset_min: "printed with every_min", since: SELF, done_slot: SELF },
  resource_requests: { ...COMMON, relay_code: SELF, phone_id: SELF, device: SELF, duplicate_of: ID },
  bulletins: { ...COMMON, event_log_id: ID, replaced_by: ID },
  bulletin_acks: { id: ID, event_id: ID, bulletin_id: ID, station_id: ID },
  event_logs: { ...COMMON, task_id: ID, batch: SELF, batch_at: SELF },
  participants: { ...COMMON, bib_key: SELF, race_id: ID, current_stop_id: ID, current_location_station_id: ID, odd_id: ID, pace_from: SELF, pace_to: SELF, leap: SELF },
  participant_status_updates: { ...COMMON, participant_id: ID, aide_station_id: ID, stop_id: ID, stop_fixed: SELF, client_id: SELF, bib_number: "printed above the entries of a bib" },
  event_documents: COMMON,
  event_overlays: { ...COMMON, color: MAP, waypoint_color: MAP, waypoint_shape: MAP, track_colors: MAP, hidden_tracks: MAP },
  changes: { id: ID, event_id: ID, record_id: ID },
  relay_phones: { id: ID, event_id: ID, station_id: ID, device: SELF },
  relay_forms: { id: ID, event_id: ID, client_id: SELF },
  arrivals: { id: ID, event_id: ID, client_id: SELF, key: SELF, record_id: ID, joined: SELF, last: SELF },
  reviews: { id: ID, event_id: ID, arrival_id: ID, record_id: ID },
  station_updates: { id: ID, event_id: ID, station_id: ID, state: "what the lines were made from" },
  station_links: { id: ID, event_id: ID, station_id: ID },
};

const FLAG = { off_course: "not on the course of this race", too_soon: "too soon to be right", backwards: "was past there before" };
const REASON = { deleted: "Deleted by net control, then the device's copy arrived", changed: "Corrected by net control, then the device's copy arrived", station: "Net control has it at another station, at the same time", time: "The two times are more than 5 minutes apart", unheard: "Net control has it, but it was not on the device's sheet" };
const ANSWER = { mine: "NCO record kept", theirs: "device record kept", both: "both kept" };
const COLLECTION = { event_logs: "Log entry", participant_status_updates: "Bib entry", resource_requests: "Request" };
const FIELD = { update_type: "entry", aide_station_name: "station", from_callsign: "from", from_station: "from station", to_station: "to", message_type: "message type", station_name: "station", runner_name: "name", bib_number: "bib", acknowledged_by: "acknowledged by", requested_by: "requested by", fulfilled_by: "fulfilled by", recorded_by: "recorded by", check_status: "check", check_until: "until", made_at: "made at", form_code: "form" };
const KINDS = { communication: "Radio", note: "Note", task_completion: "Task", system_event: "System" };
const VIA = { radio: "by radio", phone: "from a device, later", both: "by radio and from the device" };

/** All records of an event: { event, aide_stations: [...], ... }, as they are stored. */
function load(app, eventId) {
  const T = require(`${__hooks}/lib/transfer.js`), d = { event: T.raw(app.findRecordById("events", eventId), app, true) };
  T.collections(app).forEach((c) => { d[c] = app.findRecordsByFilter(c, "event_id = {:e}", "", 0, 0, { e: eventId }).map((r) => T.raw(r, app, true)); });
  return d;
}

/**
 * [{ key, title, note, heads: [[label, width %]], rows: [{ cells: [text], more: [[label, text]] } | { group: text }], none }], or with html
 * instead of rows. f: { at(iso): "Apr 3 18:30", full(iso): with the year, zone }.
 */
function sections(d, f) {
  const ev = d.event, tz = f.zone, by = (list, ...keys) => [...list].sort((a, b) => { for (const k of keys) { const x = a[k], y = b[k]; if (x !== y) return typeof x === "number" ? x - y : String(x) < String(y) ? -1 : 1; } return 0; });
  const bibOrder = (a, b) => (parseInt(a.bib_number, 10) || 0) - (parseInt(b.bib_number, 10) || 0) || String(a.bib_number).localeCompare(String(b.bib_number));
  const index = (list) => { const m = {}; list.forEach((x) => { m[x.id] = x; }); return m; }, at = (x) => (x ? f.at(x) : ""), yes = (v) => (v ? "yes" : ""), span = (a, b) => [at(a), b && `to ${at(b)}`].filter(Boolean).join(" ");
  const stations = index(d.aide_stations), freqs = index(d.frequencies), races = index(d.races), bibs = index(d.participants), entries = index(d.participant_status_updates), stops = index(d.race_stops), logs = index(d.event_logs), requests = index(d.resource_requests);
  const place = (id, name) => (stations[id] ? stations[id].name : name || ""), channel = (id) => (freqs[id] ? freqs[id].name : "");
  const spot = (n) => Number(Number(n).toFixed(6)), where = (r) => (r.latitude || r.longitude ? `${spot(r.latitude)}, ${spot(r.longitude)}` : ""), tracked = (r) => [r.position_source !== "None" && r.position_source, r.tracking_identifier].filter(Boolean).join(" ");
  const pace = (mph) => { if (!(mph > 0)) return ""; const s = Math.round(3600 / mph); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} per mile`; }, min = (n) => (n ? `${n} min` : "");
  const row = (cells, ...more) => ({ cells: cells.map((c) => (c === 0 ? "0" : c ? String(c) : "")), more: more.filter(([, v]) => v).map(([k, v]) => [k, String(v)]) });
  const S = (key, title, heads, rows, none, note) => ({ key, title, heads, rows, none, note });
  const clean = (v) => (v === null || v === undefined || v === "" ? "(empty)" : v === true ? "yes" : v === false ? "no" : Array.isArray(v) ? v.map(clean).join(", ") : typeof v === "object" ? Object.keys(v).map((k) => `${k} ${clean(v[k])}`).join(", ") : /^\d{4}-\d\d-\d\d[T ].*Z$/.test(v) ? f.at(v) : String(v));
  // what somebody changed or sent, without the ids in it
  const readable = (o) => Object.keys(o || {}).filter((k) => !/(^|_)id$|^station$|^stop_|^flag$|^record$|^anyway$|^batch|^device$|^relay_code$|^phone_id$|^duplicate_of$|^received_at$|^bib_key$/.test(k) || (k === "station" && stations[o[k]] && !o.station_name));
  const words = (o) => readable(o).filter((k) => o[k] !== "" && o[k] !== null && o[k] !== false && o[k] !== 0).map((k) => `${FIELD[k] || k.replace(/_/g, " ")}: ${k === "station" ? place(o[k]) : clean(o[k])}`).join("; ");
  const out = [];

  out.push(S("event", "Event", [["", 28], ["", 72]], [["Name", ev.name], ["Incident", ev.incident_name], ["Status", ev.status], ["Where", ev.location], ["From", ev.start_datetime ? f.full(ev.start_datetime) : ev.date], ["To", ev.end_datetime && f.full(ev.end_datetime)], ["Time zone", ev.timezone && `${ev.timezone} (${tz})`], ["Net control", ev.net_control_callsign],
    ["Bib tracking", ev.tracking === "InOut" ? "In and out of each station" : "Seen at each station"], ["Messages sent by net control", ev.nco_needs_ack ? "Need an acknowledgement" : "Need no acknowledgement"], ["Offline: paper log after", min(ev.offline_paper_min)], ["Offline: read out by radio after", min(ev.offline_radio_min)], ["Documents", ev.documents_url], ["Notes", ev.notes]].filter(([, v]) => v).map((c) => row(c)), ""));
  out.push({ key: "briefing", title: "Briefing", html: ev.discussion, none: "No briefing." });
  out.push({ key: "radio_plan", title: "Radio operations plan", html: ev.conops_comms, none: "No plan." });
  out.push(S("frequencies", "Radio frequencies", [["Name", 24], ["MHz", 12], ["Tone", 10], ["Offset", 10], ["Mode", 10], ["Use", 14], ["Remarks", 20]], by(d.frequencies, "sort_order", "name").map((x) => row([x.name, x.frequency_mhz ? x.frequency_mhz.toFixed(4) : "", x.tone, x.repeater_offset || "Simplex", x.mode, x.use, x.remarks], ["Notes", x.notes])), "None."));
  out.push(S("stations", "Positions and stations", [["ID", 9], ["Name", 27], ["Type", 13], ["Status", 10], ["Primary", 14], ["Backup", 13], ["Open", 14]], by(d.aide_stations, "sort_order", "name").map((s) => row([s.station_id, s.name, s.type, s.status, channel(s.primary_frequency_id), channel(s.backup_frequency_id), span(s.start_datetime, s.end_datetime)], ["Address", s.address], ["Location", where(s)], ["Waypoint", s.waypoint_name], ["Tracked by", tracked(s)], ["Assets", (s.assets || []).join(", ")], ["Notes", s.notes])), "None."));
  out.push(S("personnel", "Personnel", [["Callsign", 13], ["Name", 21], ["Role", 16], ["License", 12], ["Status", 10], ["Phone", 12], ["E-mail", 16]], by(d.operators, "callsign").map((o) => row([o.callsign, o.full_name, o.role, o.license_class, o.status, o.phone, o.email], ["Certifications", (o.certifications || []).join(", ")], ["Last heard", at(o.last_heard)], ["Location", where(o)], ["Tracked by", tracked(o)], ["Mode at sign-in", { nco: "Net Control", operator: "Station Operator", crew: "Station Crew" }[o.default_mode]], ["Notes", o.notes])), "None."));
  out.push(S("assignments", "Assignments", [["Callsign", 14], ["Station", 26], ["Role", 22], ["Status", 12], ["Time", 26]], by(d.assignments, "station_name", "start_time").map((a) => row([a.operator_callsign, a.station_name, a.role, a.status, span(a.start_time, a.end_time)], ["Notes", a.notes])), "None."));
  out.push(S("nco_tasks", "Net control tasks", [["Task", 24], ["When", 18], ["Last done", 13], ["By", 11], ["What", 34]], by(d.nco_tasks, "label").map((x) => row([x.label, x.every_min ? `every ${x.every_min} min${x.offset_min ? `, at ${x.offset_min} past` : ""}` : x.times.split(",").join(", "), at(x.done_at), x.done_by, x.description])), "None."));
  out.push(S("races", "Races and courses", [["Stop", 8], ["Station", 46], ["Mile", 14], ["Closes", 32]], by(d.races, "sort_order", "name").flatMap((r) => [{ group: r.name, more: row([], ["Label", r.label], ["Start", r.start_time && f.full(r.start_time)], ["Expected pace", pace(r.baseline_mph)], ["Too fast", pace(r.fast_mph)], ["Fastest to the next gate", pace(r.gate_mph)], ["Fastest to the finish", pace(r.finish_mph)], ["After the first leg", r.pace_source === "Course" ? "the race's expected pace" : "each bib's own pace"], ["Late after", min(r.late_min)], ["Overdue after", min(r.overdue_min)], ["Too long in a station", min(r.station_max_min)], ["Check again after", min(r.check_min)], ["Margin", r.margin_pct && `${r.margin_pct}% of the leg`]).more },
    ...by(d.race_stops.filter((s) => s.race_id === r.id), "position").map((s) => row([s.position, place(s.station_id), s.mile, at(s.cutoff)]))]), "None."));
  out.push(S("map_files", "Map files", [["Name", 26], ["File", 24], ["Tracks and areas", 50]], by(d.event_overlays, "name").flatMap((o) => { const all = (o.geojson && o.geojson.features) || [], points = all.filter((x) => x.geometry && x.geometry.type === "Point");
    return [row([o.name, o.source_file, all.filter((x) => x.geometry && x.geometry.type !== "Point").map((x) => (x.properties && x.properties.name) || "without a name").join(", ")]), ...points.map((x) => row([`Waypoint: ${(x.properties && x.properties.name) || "without a name"}`, `${spot(x.geometry.coordinates[1])}, ${spot(x.geometry.coordinates[0])}`, (x.properties && (x.properties.desc || x.properties.description)) || ""]))]; }), "None.", "The lines themselves are on the Map page and in the event file."));
  out.push(S("documents", "Documents", [["Name", 28], ["File", 32], ["What", 40]], by(d.event_documents, "name").map((x) => row([x.name, [x.file_url, x.file && x.file.name].filter(Boolean).join(" "), x.description], ["Type", x.file_type], ["Size", x.size_bytes ? `${x.size_bytes} bytes` : ""])), "None."));
  out.push(S("requests", "Resource requests", [["Made", 13], ["Station", 18], ["Type", 11], ["Item", 26], ["Quantity", 10], ["Priority", 10], ["Status", 12]], [...d.resource_requests].sort((a, b) => ((a.made_at || a.created_date) < (b.made_at || b.created_date) ? -1 : 1)).map((r) => row([at(r.made_at || r.created_date), r.station_name, r.type, r.item, [r.quantity || "", r.unit].filter(Boolean).join(" "), r.priority, r.status], ["Requested by", r.requested_by], ["Fulfilled by", r.fulfilled_by], ["Acknowledged by", r.acknowledged_by || (r.acknowledged ? "yes" : "")], ["Came", VIA[r.via]], ["Form", r.form_code], ["Perhaps the same as", requests[r.duplicate_of] && requests[r.duplicate_of].item], ["Notes", r.notes])), "None."));
  out.push(S("bulletins", "Bulletins", [["Issued", 13], ["Number", 9], ["Priority", 11], ["From", 21], ["To", 21], ["Subject", 25]], by(d.bulletins, "created_date").map((b) => ({ ...row([[b.date, b.time].filter(Boolean).join(" ") || at(b.created_date), b.message_number, b.priority, b.from_name, b.to, b.subject], ["Approved by", b.approved_by], ["Mailed to", b.sent_count], ["Reply", b.reply], ["Reply by", b.reply_by], ["Withdrawn", b.withdrawn_at && [at(b.withdrawn_at), b.withdrawn_by && `by ${b.withdrawn_by}`, b.withdrawn_why].filter(Boolean).join(", ")], ["Replaced by", b.replaced_by && (d.bulletins.filter((x) => x.id === b.replaced_by).map((x) => x.message_number || x.subject)[0] || "another one")], ["Stations that have it", d.bulletin_acks.filter((a) => a.bulletin_id === b.id).map((a) => `${place(a.station_id)} (${{ device: "ACK", voice: "by radio", text: "by text" }[a.how] || a.how}${a.by ? `, ${a.by}` : ""}, ${at(a.at)})`).join("; ")]), html: b.message })), "None."));
  out.push(S("log", "Log", [["Time", 13], ["Kind", 8], ["From", 18], ["To", 14], ["Priority", 9], ["Entry", 38]], by(d.event_logs, "created_date").map((m) => row([at(m.created_date), KINDS[m.type] || m.type, [m.from_callsign, m.from_station].filter(Boolean).join(" / "), m.to_station, m.type === "communication" ? m.priority : "", m.content], ["Type", m.type === "communication" ? m.message_type : ""], ["Task", m.task_label], ["Acknowledged by", m.acknowledged_by || (m.acknowledged && m.type === "communication" ? "yes" : "")], ["Received", at(m.received_at)], ["Form", m.form_code])), "Empty."));
  out.push(S("bibs", "Bibs", [["Bib", 8], ["Name", 24], ["Race", 13], ["Status", 11], ["Last seen at", 22], ["As", 9], ["Time", 13]], [...d.participants].sort(bibOrder).map((p) => row([p.bib_number, p.runner_name, races[p.race_id] ? races[p.race_id].label || races[p.race_id].name : "", p.status, p.current_location_name, p.last_sighting_type, at(p.last_update_date)], ["Pace", pace(p.pace_mph)], ["Counted from", p.clock_start && `mile ${p.clock_mile} at ${at(p.clock_start)}`], ["In since", at(p.in_since)], ["Check", [p.check_status, p.check_until && `until ${at(p.check_until)}`, p.check_at && `at ${at(p.check_at)}`, p.check_by && `by ${p.check_by}`, p.check_comment].filter(Boolean).join(", ")], ["Arrived after closing at", p.missed_gates.split(",").map((id) => (stops[id] ? place(stops[id].station_id) : "")).filter(Boolean).join(", ")], ["Last entry", FLAG[p.odd_flag]], ["Notes", p.notes])), "None."));
  const mine = {};
  by(d.participant_status_updates, "timestamp").forEach((u) => { (mine[u.participant_id] = mine[u.participant_id] || []).push(u); });
  out.push(S("bib_entries", "Bib entries", [["Time", 14], ["Entry", 22], ["Station", 24], ["Comment", 26], ["By", 14]], [...d.participants].sort(bibOrder).filter((p) => mine[p.id]).flatMap((p) => [{ group: `Bib ${p.bib_number} ${p.runner_name}`, more: [] }, ...mine[p.id].map((u) => ({ when: String(u.timestamp), ...row([at(u.timestamp), u.check_status ? `Check: ${u.check_status}` : u.update_type, place(u.aide_station_id, u.aide_station_name), u.comment, u.recorded_by], ["Mile", u.mile || ""], ["Until", at(u.check_until)], ["Came", VIA[u.via]], ["Form", u.form_code], ["Not counted", FLAG[u.flag]]) }))]), "None."));
  out.push(S("forms", "Forms read over the radio", [["Entered", 13], ["Code", 8], ["Sheet", 11], ["Station", 24], ["Read by", 13], ["Entered by", 13], ["In it", 18]], by(d.relay_forms, "at").map((r) => row([at(r.at), r.code, r.sheet, r.station_name, r.read_by, r.entered_by, r.summary], ["Lines that did not arrive", r.missing], ["The station had update", r.have || ""])), "None."));
  const now = (a) => { const u = a.kind === "bib" ? entries[a.record_id] : a.kind === "request" ? requests[a.record_id] : logs[a.record_id]; return !u ? null : a.kind === "bib" ? { bib: (bibs[u.participant_id] || u).bib_number, type: u.update_type, station: u.aide_station_id, at: u.timestamp } : a.kind === "request" ? { type: u.type, item: u.item } : {}; };
  const minute = (x) => Math.floor((Date.parse(String(x || "").replace(" ", "T")) || 0) / 60000), low = (x) => String(x === undefined || x === null ? "" : x).trim().toUpperCase();
  const other = d.arrivals.filter((a) => a.kind === "bib" || a.kind === "request").filter((a) => { const s = a.data || {}, n = now(a); return !n || ["bib", "type", "station", "item"].some((k) => k in n && k in s && low(n[k]) !== low(s[k])) || (n.at && s.at && Math.abs(minute(n.at) - minute(s.at)) > 1); });
  out.push(S("received", "Received otherwise than it is now", [["Time", 13], ["How", 20], ["Sheet", 11], ["What was sent", 56]], by(other, "at").map((a) => row([at(a.at), `${a.kind === "bib" ? "Bib entry" : "Request"}, ${VIA[a.via] || "online"}`, a.sheet, words(a.data)], ["Form", a.form], ["Now", now(a) ? words(now(a)) : "deleted, or left out by net control"])), "None.", "Every other line that a station sent is in this report as it was sent."));
  out.push(S("reviews", "Data review", [["Time", 13], ["Station", 17], ["Why", 24], ["NCO record", 23], ["Device record", 23]], by(d.reviews, "at").map((r) => row([at(r.at), r.station_name, REASON[r.reason] || r.reason, words(r.mine), words(r.theirs)], ["About", r.kind === "bib" ? "a bib entry" : "a request"], ["Sheet", r.sheet], ["Form", r.form], ["Decided", r.decision ? `${ANSWER[r.decision] || r.decision}, by ${r.decided_by || "nobody named"}, ${at(r.decided_at)}` : "not yet"])), "None."));
  out.push(S("changes", "Changed or deleted afterwards", [["Time", 13], ["What", 14], ["By", 13], ["Before", 30], ["After", 30]], by(d.changes, "at").map((c) => row([at(c.at), `${COLLECTION[c.collection] || c.collection} ${c.action === "delete" ? "deleted" : "changed"}`, c.by || c.login, words(c.before), c.action === "delete" ? "" : readable(c.after).map((k) => `${FIELD[k] || k.replace(/_/g, " ")}: ${clean(c.after[k])}`).join("; ")], ["Signed in as", c.by ? c.login : ""])), "None."));
  out.push(S("updates", "Updates sent to stations", [["Made", 13], ["Station", 20], ["Update", 14], ["By", 12], ["Text", 41]], by(d.station_updates, "at").map((u) => row([at(u.at), place(u.station_id), `${u.number}${u.base ? `, changes since ${u.base}` : ", everything"}`, u.by, (u.lines || []).map((l) => l.text).join("\n")])), "None."));
  out.push(S("connections", "Station connections", [["Station", 26], ["Last seen", 14], ["Since", 14], ["By", 14], ["Signed in there", 32]], by(d.station_links, "seen").map((l) => row([place(l.station_id), at(l.seen), at(l.since), l.by, Object.keys(l.people || {}).map((k) => `${k || "without a callsign"} ${span(l.people[k].first, l.people[k].seen)}`).join(", ")], ["Lost in the last hour", l.drops ? `${l.drops} times` : ""], ["Sheets of its devices start with", d.relay_phones.filter((x) => x.station_id === l.station_id).map((x) => x.prefix).join(", ")])), "None."));
  return out;
}

/** The report, in the look of the paper forms. */
function report(app, eventId) {
  const T = require(`${__hooks}/lib/tz.js`), F = require(`${__hooks}/lib/icsForms.js`), d = load(app, eventId), tz = d.event.timezone || "America/Phoenix";
  const f = { at: (x) => T.fmtShort(x, tz), full: (x) => T.fmtYear(x, tz), zone: T.zoneName(new Date(), tz) }, e = require(`${__hooks}/lib/branding.js`).esc;
  const more = (list) => (list.length ? `<div class="more">${list.map(([k, v]) => `<span>${k}: <b>${e(v)}</b></span>`).join(" ")}</div>` : "");
  const all = sections(d, f), body = all.map((s) => {
    let inside = "";
    if (s.html !== undefined) inside = s.html ? `<div class="text">${s.html}</div>` : "";
    else if (s.rows.length) {
      const n = s.heads.length;
      inside = `<table><colgroup>${s.heads.map(([, w]) => `<col style="width:${w}%">`).join("")}</colgroup>${s.heads.some(([h]) => h) ? `<thead><tr>${s.heads.map(([h]) => `<th>${h}</th>`).join("")}</tr></thead>` : ""}${s.rows.map((r) => (r.group ? `<tbody><tr class="group"><td colspan="${n}"><b>${e(r.group)}</b>${more(r.more)}</td></tr></tbody>`
        : `<tbody><tr>${r.cells.map((c, i) => `<td>${i ? e(c) : `<b>${e(c)}</b>`}</td>`).join("")}</tr>${r.more.length || r.html ? `<tr class="rest"><td colspan="${n}">${r.html ? `<div>${r.html}</div>` : ""}${more(r.more)}</td></tr>` : ""}</tbody>`)).join("")}</table>`;
    }
    const count = s.rows ? s.rows.filter((r) => !r.group).length : 0;
    return `<h2 id="${s.key}">${s.title}${s.rows && s.key !== "event" && count ? ` (${count})` : ""}</h2>${s.note && inside ? `<p class="how">${s.note}</p>` : ""}${inside || `<p class="none">${s.none}</p>`}`;
  }).join("");
  const css = `<style>.all h2 { font-size: 12pt; margin-top: 16px; } .all table { page-break-inside: auto; } .all tbody { break-inside: avoid; } .all td { vertical-align: top; white-space: pre-line; } .all .rest td { border-top: 0; font-size: 8pt; } .all .group td { background: #f3f3f3; } .all .group { break-after: avoid; } .more span { margin-right: 12px; } .more { font-size: 8pt; } .contents { columns: 2; font-size: 9pt; margin: 8px 0; } .contents a { display: block; color: #000; }</style>`;
  const head = `<header><h1>Everything</h1><b>${e(d.event.name)}</b></header><p class="how">All that ECS has on this event, as of ${f.full(new Date().toISOString())}. Times are ${f.zone}, 24-hour. It has names, phone numbers and what was written about people.</p><div class="contents">${all.map((s) => `<a href="#${s.key}">${s.title}</a>`).join("")}</div>`;
  return F.paperDocument(`${e(d.event.name)}: everything`, `${css}<section class="ics all">${head}${body}</section>`);
}

module.exports = { NOT_PRINTED, load, sections, report };
