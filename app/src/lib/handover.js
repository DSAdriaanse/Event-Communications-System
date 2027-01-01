// Messages that a station made for net control (lib/exchange.js), until net control has confirmed them. The numbered lines are kept as they
// were sent: net control may ask for "line 3 again" an hour later, when some of the entries have gone out by themselves.
import { linesOf, MAX_ENTRIES } from "@/lib/exchange";
import { markHanded, markRelayed, putOnSheet } from "@/lib/outbox";
import { sheetCode } from "@/lib/relay";

const KEY = "ecs_messages";
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; } };
const keep = (list) => localStorage.setItem(KEY, JSON.stringify(list));      // throws when the device is full: the caller says so

/** [{ sheet, eventId, tz, station, by, at, lines: [{ n, text, ids }], form? }] of this event, the newest first. */
export const messagesOf = (eventId) => load().filter((m) => m.eventId === eventId).sort((a, b) => (a.at < b.at ? 1 : -1));

/** One message out of entries of one station (a record); more than fit on a sheet stay for the next one. */
export function makeMessage({ eventId, tz, station, by, entries }) {
  const chosen = entries.slice(0, MAX_ENTRIES), sheet = sheetCode(eventId, station), ids = chosen.map((e) => e.clientId);
  keep([...load().filter((m) => !m.form), { sheet, eventId, tz, station: station.name, by, at: new Date().toISOString(), lines: linesOf(chosen, tz) }]);
  putOnSheet(ids, sheet, station); markHanded(ids);
  return sheet;
}
const idsOf = (m) => m.lines.flatMap((l) => l.ids);

/** Net control read back its confirmation code. */
export function confirmMessage(m, form) { markRelayed(idsOf(m), form); keep(load().map((x) => (x.sheet === m.sheet && x.eventId === m.eventId ? { ...x, form: form || "-" } : x))); }
/** Not sent after all: the entries can be read out, or go in another message. */
export function undoMessage(m) { markHanded(idsOf(m), false); dropMessage(m); }
export function dropMessage(m) { keep(load().filter((x) => !(x.sheet === m.sheet && x.eventId === m.eventId))); }
