// Lays what a station heard from net control (lib/update.js) over the lists that it has, for reading only. Pure.
// The result is made each time a page asks, while there is no connection. It is never stored, and never goes to the waiting entries
// (lib/outbox.js) or to the copy (api/copy.js), so nothing in it can be sent back to net control.
import { plain, when, WORD } from "./exchange.js";
import { stationCode } from "./relay.js";
import { bibName, requestParts } from "./update.js";

const STATUS = ["Pending", "Approved", "En Route", "Fulfilled", "Cancelled"], URGENCY = ["Routine", "Urgent", "Emergency"], PRIORITY = ["Routine", "Welfare", "Priority", "Emergency"];
const ENDED = { DNF: "DNF", DNS: "DNS", FINISH: "Completed", WITHDRAWN: "Withdrawn" };
const TYPE = Object.fromEntries(Object.entries(WORD).map(([k, v]) => [v, k]));
const word = (list, s) => list.find((x) => x.toUpperCase() === String(s || "").toUpperCase());
const iso = (ms) => new Date(ms).toISOString();
/** "31DEC 1126" -> ms or null */
const time = (s, c) => { const [d, t] = String(s || "").split(" "); return d?.length === 5 && t ? when(d, t, c.tz, c.now) : null; };
/** Records made up here have an id that the server does not know and would refuse. */
export const isNetRow = (id) => String(id || "").startsWith("net-");

/** One use each: two requests for the same thing in the same minute are two. */
function matcher(rows, keyOf) {
  const m = new Map();
  rows.forEach((r, i) => { const k = keyOf(r); m.set(k, [...(m.get(k) || []), i]); });
  return (k) => m.get(k)?.shift();
}

const RULES = {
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
    return out;
  },
};
/** Whether an update says anything about this list. */
export const saysSomething = (col, state) => !!state && ({ resource_requests: state.REQ.length, participants: Object.keys(state.pos || {}).length, event_logs: state.MSG.length }[col] || 0) > 0;

/**
 * rows of a collection as this device has them, or undefined when it has none -> the same with the update over it.
 * c: { eventId, state, at (ms), station: { name }, stations, tz, now, copyAt (ms) }. A copy that is newer than the update stays as it is.
 */
export function withNet(col, rows, c) {
  if (!c?.state || (rows && c.copyAt >= c.at)) return rows;
  // no copy at all, as on an address without https: the update is better than an empty page
  if (!rows && col === "events") return rows;
  const have = rows || (col === "aide_stations" ? c.stations : []);
  return RULES[col] ? RULES[col](have, c) : have;
}
