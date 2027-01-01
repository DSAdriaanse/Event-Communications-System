// Lays what a station heard from net control (lib/update.js) over the lists that it has, for reading only. Pure.
// The result is made each time a page asks, while there is no connection. It is never stored, and never goes to the waiting entries
// (lib/outbox.js) or to the copy (api/copy.js), so nothing in it can be sent back to net control.
import { plain, when, WORD } from "./exchange.js";
import { toEventLocalInput } from "./eventTime.js";
import { stationCode } from "./relay.js";
import { bibName, OFF, requestParts } from "./update.js";

const STATUS = ["Pending", "Approved", "En Route", "Fulfilled", "Cancelled"], URGENCY = ["Routine", "Urgent", "Emergency"], PRIORITY = ["Routine", "Welfare", "Priority", "Emergency"];
const ENDED = { DNF: "DNF", DNS: "DNS", FINISH: "Completed", WITHDRAWN: "Withdrawn" };
const TYPE = Object.fromEntries(Object.entries(WORD).map(([k, v]) => [v, k]));
const word = (list, s) => list.find((x) => x.toUpperCase() === String(s || "").toUpperCase());
const iso = (ms) => new Date(ms).toISOString();
/** "31DEC 1126" -> ms or null */
const time = (s, c) => { const [d, t] = String(s || "").split(" "); return d?.length === 5 && t ? when(d, t, c.tz, c.now) : null; };
/** Lines made up here, and those of waiting entries (lib/waitingRows.js), have an id that the server does not know and would refuse. */
export const isNetRow = (id) => /^(net|wait)-/.test(String(id || ""));

/** One use each: two requests for the same thing in the same minute are two. */
function matcher(rows, keyOf) {
  const m = new Map();
  rows.forEach((r, i) => { const k = keyOf(r); m.set(k, [...(m.get(k) || []), i]); });
  return (k) => m.get(k)?.shift();
}

/** The bulletins of an update: [{ ms, priority, from, number, to, subject, text }] */
export const bulletinsOf = (state, c) => (state?.BUL || []).map((line) => {
  const [head, from, number, to, subject, ...text] = line.split(" | ").map((x) => (x === "-" ? "" : x)), [d, t, urgency] = head.split(" ");
  return { line, ms: time(`${d} ${t}`, c), priority: word(PRIORITY, urgency) || "Routine", from, number, to, subject, text: text.join(" | ") };
});
const html = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const same = (s) => plain(s).toUpperCase();

const RULES = {
  bulletins(rows, c) {
    const out = [...rows], find = matcher(rows, (r) => `${Math.floor(Date.parse(r.created_date) / 60000)}|${same(r.subject)}`), name = (number, subject) => `${same(number || "-")}|${same(subject)}`;
    const all = bulletinsOf(c.state, c), off = new Map(), isOff = (b) => b.subject.toUpperCase().startsWith(OFF);
    all.filter(isOff).forEach((b) => off.set(name(b.number, b.subject.slice(OFF.length)), b));
    const add = (b, n, subject, more) => {
      const at = iso(b.ms || c.at), local = toEventLocalInput(at, c.tz);
      out.push({ id: `net-u${n}`, event_id: c.eventId, message_number: b.number, to: b.to, from_name: b.from, subject, date: local.slice(0, 10), time: local.slice(11), priority: b.priority, message: `<p>${html(b.text)}</p>`, approved_by: "", reply: "", event_log_id: "", created_date: at, from_net: c.at, ...more });
    };
    all.forEach((b, n) => { if (!isOff(b) && find(`${Math.floor(b.ms / 60000)}|${same(b.subject)}`) === undefined) add(b, n, b.subject); });
    // one that net control withdrew is marked where it is, and is a line of its own only when this station never had it
    const ended = (x) => ({ withdrawn_at: iso(x.ms || c.at), withdrawn_by: x.from, withdrawn_why: x.text }), met = new Set();
    out.forEach((r, i) => { const k = name(r.message_number, r.subject), x = off.get(k); if (!x) return; met.add(k); if (!r.withdrawn_at) out[i] = { ...r, ...ended(x), from_net: c.at }; });
    all.forEach((b, n) => { const subject = b.subject.slice(OFF.length); if (isOff(b) && !met.has(name(b.number, subject))) { met.add(name(b.number, subject)); add(b, n, subject, { message: "", ...ended(b) }); } });
    return out;
  },
  resource_requests(rows, c) {
    const out = [...rows], key = (what, at) => `${what}|${at}`.toUpperCase(), mine = rows.map((r) => (r.station_name === c.station.name ? requestParts(r, c.tz) : null));
    const find = matcher(rows.map((_, i) => i), (i) => (mine[i] ? key(mine[i][0], mine[i][1]) : `-${i}`));
    c.state.REQ.forEach((line, n) => {
      const [status, what = "", at, urgency] = line.split(" | "), i = find(key(what, at || "")), known = word(STATUS, status) || status, ms = time(at, c), cut = what.indexOf(": ");
      if (i !== undefined) { out[i] = { ...rows[i], status: known, priority: word(URGENCY, urgency) || rows[i].priority, from_net: c.at }; return; }
      out.push({ id: `net-r${n}`, event_id: c.eventId, type: cut > 0 ? what.slice(0, cut) : "Other", item: cut > 0 ? what.slice(cut + 2) : what, quantity: 0, unit: "", status: known, priority: word(URGENCY, urgency) || "Routine", station_name: c.station.name, requested_by: "", notes: "", acknowledged: true, made_at: ms ? iso(ms) : "", created_date: iso(ms || c.at), from_net: c.at });
    });
    return out;
  },
  participants(rows, c) {
    if (!c.state.pos) return rows;
    const out = [...rows], find = matcher(rows, (r) => String(r.bib_number).trim().toUpperCase());
    Object.entries(c.state.pos).forEach(([code, v]) => {
      const bib = bibName(code), [place, said, t] = v.split(" "), ms = Number(t), i = find(bib.toUpperCase()), old = i === undefined ? null : rows[i];
      if (old && Date.parse(old.last_update_date) >= ms) return;                        // what is here is at least as new
      const st = c.stations.filter((s) => stationCode(s.station_id, s.name) === place), one = st.length === 1 ? st[0] : null;
      const v2 = { status: ENDED[said] || "Active", last_sighting_type: TYPE[said] || "Seen", current_location_station_id: one?.id || "", current_location_name: one?.name || (place === "-" ? "" : place), last_update_date: iso(ms), from_net: c.at };
      if (old) out[i] = { ...old, ...v2 }; else out.push({ id: `net-b${code}`, event_id: c.eventId, bib_number: bib, runner_name: "", race_id: "", notes: "", created_date: iso(ms), ...v2 });
    });
    return out;
  },
  event_logs(rows, c) {
    const key = (at, text) => `${at}|${plain(text)}`.toUpperCase(), out = [...rows];
    const find = matcher(rows, (r) => (r.type === "communication" ? key(Math.floor(Date.parse(r.created_date) / 60000), r.content) : "-"));
    c.state.MSG.forEach((line, n) => {
      const [head, from, ...text] = line.split(" | "), [d, t, urgency] = head.split(" "), ms = time(`${d} ${t}`, c), content = text.join(" | ");
      if (find(key(Math.floor(ms / 60000), content)) !== undefined) return;
      out.push({ id: `net-m${n}`, event_id: c.eventId, type: "communication", from_station: from, from_callsign: "", to_station: c.station.name, priority: word(PRIORITY, urgency) || "Routine", message_type: "General", content, acknowledged: true, created_date: iso(ms || c.at), from_net: c.at });
    });
    // whole, because there may be no page to open for it here. Not when its own line in the log is here already
    const issued = rows.filter((r) => r.type === "system_event").map((r) => same(r.content));
    bulletinsOf(c.state, c).forEach((b, n) => {
      if (issued.some((x) => x.includes(same(`Bulletin Issued: "${b.subject}"`)))) return;
      out.push({ id: `net-v${n}`, event_id: c.eventId, type: "communication", from_station: b.from || "Net Control", from_callsign: "", to_station: b.to || "All Operators", priority: b.priority, message_type: "General", content: `Bulletin${b.number ? ` ${b.number}` : ""}: ${b.subject}. ${b.text}`, acknowledged: true, created_date: iso(b.ms || c.at), from_net: c.at });
    });
    return out;
  },
  frequencies(rows, c) {
    if (!c.state.FRQ.length) return rows;
    const find = matcher(rows, (r) => plain(r.name).toUpperCase());
    // the whole list: what is not in it is not used anymore
    return c.state.FRQ.map((line, n) => {
      const parts = line.split(" | "), tags = {}, loose = [];
      parts.slice(1).forEach((x, i) => { const m = i > 0 && /^(use|offset|tone|mode) (.+)$/i.exec(x) || /^(offset|tone) (.+)$/i.exec(x); if (m) tags[m[1].toLowerCase()] = m[2]; else loose.push(x); });
      if (loose.length > 1) { tags.use ??= loose.shift(); if (loose.length > 1) tags.mode ??= loose[1]; }          // as updates were written at first
      const v = { name: loose[0] || "", frequency_mhz: Number(parts[0]) || parts[0], use: tags.use || "", repeater_offset: tags.offset || "", tone: tags.tone || "", mode: tags.mode || "" }, i = find(v.name.toUpperCase()), old = i === undefined ? null : rows[i];
      const same = old && Number(old.frequency_mhz) === v.frequency_mhz && ["use", "repeater_offset", "tone", "mode"].every((k) => plain(old[k]).toUpperCase() === plain(v[k]).toUpperCase());
      return same ? old : { remarks: "", notes: "", ...old, ...v, ...(old ? { name: old.name } : { id: `net-f${n}`, event_id: c.eventId, sort_order: n }), from_net: c.at };
    });
  },
  assignments(rows, c) {
    const out = [...rows], here = (r) => r.station_name === c.station.name, find = matcher(rows, (r) => (here(r) ? r.operator_callsign.toUpperCase() : "-"));
    c.state.ASG.forEach((line, n) => {
      const [callsign, ...more] = line.split(" | "), span = more.find((x) => /^\d{2}[A-Z]{3} \d{4}/i.test(x)) || "", role = more.find((x) => x !== span) || "", [from, to] = span.split(/ to /i).map((x) => time(x, c)), i = find(callsign.toUpperCase()), old = i === undefined ? null : rows[i];
      const v = { role, start_time: from ? iso(from) : "", end_time: to ? iso(to) : "" }, minute = (x) => Math.floor((Date.parse(x) || 0) / 60000);
      if (old && plain(old.role).toUpperCase() === role.toUpperCase() && minute(old.start_time) === minute(v.start_time) && minute(old.end_time) === minute(v.end_time)) return;
      const next = { ...v, status: from && from > c.now ? "Scheduled" : "Active", from_net: c.at };
      if (old) out[i] = { ...old, ...next }; else out.push({ id: `net-a${n}`, event_id: c.eventId, operator_id: "", operator_callsign: callsign, station_id: "", station_name: c.station.name, notes: "", ...next });
    });
    return out;
  },
};
/** Whether an update says anything about this list. */
export const saysSomething = (col, state) => !!state && ({ resource_requests: state.REQ.length, participants: Object.keys(state.pos || {}).length, event_logs: state.MSG.length + (state.BUL || []).length, bulletins: (state.BUL || []).length, frequencies: state.FRQ.length, assignments: state.ASG.length }[col] || 0) > 0;

/** Whether an update is newer than the copy. Its time has no seconds. */
export const newerThan = (at, copyAt) => at + 59999 > copyAt;

/**
 * rows of a collection as this device has them, or undefined when it has none -> the same with the update over it.
 * c: { eventId, state, at (ms), station: { name }, stations, tz, now, copyAt (ms) }. A copy that is newer than the update stays as it is.
 */
export function withNet(col, rows, c) {
  if (!c?.state || (rows && !newerThan(c.at, c.copyAt))) return rows;
  // no copy at all, as on an address without https: the update is better than an empty page
  if (!rows && col === "events") return rows;
  const have = rows || (col === "aide_stations" ? c.stations : []);
  return RULES[col] ? RULES[col](have, c) : have;
}
