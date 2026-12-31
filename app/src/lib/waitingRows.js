// What was entered here and is not on the server yet, as lines of the lists that it will be in. Pure, and for reading only: the entries
// themselves stay in lib/outbox.js. Made each time a page is drawn, so a line goes away by itself once its entry has been sent.
import { requestParts } from "./update.js";

/** The id that the server gives a request or a message is the beginning of the entry's own. */
const later = (e) => e.clientId.slice(0, 15);
const byTime = (a, b) => (a.created_date < b.created_date ? -1 : a.created_date > b.created_date ? 1 : 0);
const line = (e, v) => ({ id: `wait-${e.clientId}`, event_id: e.eventId, notes: "", acknowledged: true, created_date: e.at, waiting: e, ...v });

const RULES = {
  event_logs(rows, mine) {
    const here = new Set(rows.map((r) => r.id)), add = mine.filter((e) => e.kind === "log" && !here.has(later(e)))
      .map((e) => line(e, { type: e.data.type, content: e.data.content, priority: e.data.priority || "Routine", message_type: e.data.message_type || "General", from_callsign: e.data.from_callsign || "", from_station: e.data.from_station || "", to_station: e.data.to_station || "" }));
    return add.length ? [...rows, ...add].sort(byTime) : rows;
  },
  resource_requests(rows, mine, tz) {
    const here = new Set(rows.map((r) => r.id)), key = (r) => `${r.station_name}|${requestParts(r, tz).join("|")}`.toUpperCase(), net = rows.filter((r) => r.from_net).map(key);
    const add = mine.filter((e) => e.kind === "request" && !here.has(later(e)))
      .map((e) => line(e, { type: e.data.type, item: e.data.item, quantity: Number(e.data.quantity) || 0, unit: e.data.unit || "", status: e.data.status || "Pending", priority: e.data.priority || "Routine", station_name: e.data.station_name || "", requested_by: e.data.requested_by || "", fulfilled_by: "", notes: e.data.notes || "" }))
      // net control has it by radio and sent its status back: that line is the one to look at
      .filter((r) => { const i = net.indexOf(key(r)); if (i >= 0) net.splice(i, 1); return i < 0; });
    return add.length ? [...rows, ...add] : rows;
  },
  participants(rows, mine) {
    const last = new Map();
    mine.filter((e) => !e.kind && e.type !== "Comment").forEach((e) => { const k = e.bib.trim().toUpperCase(), old = last.get(k); if (!old || old.at <= e.at) last.set(k, e); });
    if (!last.size) return rows;
    const now = (e) => ({ status: ["DNF", "DNS", "Completed", "Withdrawn"].includes(e.type) ? e.type : "Active", last_sighting_type: e.type, last_update_date: e.at, waiting: e, from_net: undefined,
      ...(e.stationId ? { current_location_station_id: e.stationId, current_location_name: e.stationName } : {}) });
    const out = rows.map((r) => { const k = String(r.bib_number).trim().toUpperCase(), e = last.get(k); last.delete(k); return !e || Date.parse(r.last_update_date) > Date.parse(e.at) ? r : { ...r, ...now(e) }; });
    return [...out, ...[...last.values()].map((e) => ({ ...line(e), bib_number: e.bib.trim(), runner_name: "", race_id: "", ...now(e) }))];
  },
};
/** rows of a list with what is waiting here for this event. entries: useOutbox().entries */
export const withEntries = (col, rows, entries, eventId, tz) => RULES[col](rows, entries.filter((e) => e.eventId === eventId), tz);
