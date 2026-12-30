// Bulk entry: what net control types while somebody reads a list over the radio. Pure.
import { fromEventLocalInput, toEventLocalInput } from "./eventTime.js";

const MIN = 60 * 1000;

/**
 * "1005", "10:05" or "905" on the event's clock -> ms, the latest one that is not in the future: at 00:20, "2350" is yesterday.
 * null when it is not a time.
 */
export function parseClock(text, tz, now) {
  const m = /^(\d{1,2}):?([0-5]\d)$/.exec(String(text || "").trim());
  if (!m || Number(m[1]) > 23) return null;
  const hhmm = `${m[1].padStart(2, "0")}:${m[2]}`, today = toEventLocalInput(new Date(now).toISOString(), tz).slice(0, 10);
  const at = (day) => Date.parse(fromEventLocalInput(`${day}T${hhmm}`, tz));
  const t = at(today);
  return t <= now + 2 * MIN ? t : at(new Date(Date.parse(`${today}T00:00:00Z`) - 24 * 60 * MIN).toISOString().slice(0, 10));
}

/** Is this on a day before today, on the event's clock? By date: a time typed this minute can be just ahead of our clock. */
export function isEarlierDay(at, now, tz) {
  const day = (ms) => toEventLocalInput(new Date(ms).toISOString(), tz).slice(0, 10);
  return day(at) < day(now);
}

/** The same bib, kind of entry and station within 10 minutes: most likely the same thing, logged before. */
export function sameEntry(row, stationId, updates) {
  if (!row.at) return null;
  const bib = row.bib.trim().toUpperCase();
  return updates.find((u) => u.bib_number.toUpperCase() === bib && u.update_type === row.type && u.aide_station_id === stationId && Math.abs(Date.parse(u.timestamp) - row.at) <= 10 * MIN) || null;
}

/** A request that may be the same one: the same code, or the same kind from the same station within 2 hours. */
export function sameRequest(row, stationName, requests) {
  const code = row.code.trim().toUpperCase(), when = (r) => Date.parse(r.made_at || r.created_date);
  return (code && requests.find((r) => r.relay_code === code && r.station_name === stationName))
    || (row.at && requests.find((r) => r.type === row.type && r.station_name === stationName && !["Fulfilled", "Cancelled"].includes(r.status) && Math.abs(when(r) - row.at) <= 120 * MIN)) || null;
}
