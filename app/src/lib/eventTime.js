/**
 * ECS Event Time Utility
 *
 * All timestamps are stored in UTC. This module provides consistent
 * display formatting using the per-event timezone setting.
 * The parseAsUTC helper ensures timestamps are always treated as UTC
 * even when the real-time subscription returns them without a 'Z' suffix.
 */

export const TIMEZONE_OPTIONS = [
  { value: "America/Los_Angeles", label: "Pacific (PST/PDT)" },
  { value: "America/Denver",      label: "Mountain (MST/MDT)" },
  { value: "America/Phoenix",     label: "Arizona (MST, no DST)" },
  { value: "America/Chicago",     label: "Central (CST/CDT)" },
  { value: "America/New_York",    label: "Eastern (EST/EDT)" },
  { value: "America/Anchorage",   label: "Alaska (AKST/AKDT)" },
  { value: "Pacific/Honolulu",    label: "Hawaii (HST)" },
  { value: "UTC",                 label: "UTC" },
];

/**
 * Parses an ISO timestamp string as UTC, regardless of whether it
 * includes a 'Z' suffix or timezone offset.  This prevents the browser
 * from interpreting bare ISO strings (e.g. "2026-06-29T12:00:00.000")
 * as local time — which is what happens when the real-time subscription
 * delivers entity data without the trailing 'Z'.
 */
export function parseAsUTC(isoStr) {
  if (!isoStr) return null;
  const str = String(isoStr);
  // Already has timezone info (Z or +/-HH:MM offset)?
  if (/[Zz]$/.test(str) || /[+-]\d{2}:?\d{2}$/.test(str)) {
    return new Date(str);
  }
  // Bare ISO string — treat as UTC
  return new Date(str + "Z");
}

/** UTC ISO string -> "YYYY-MM-DDTHH:MM" on the event's clock, for datetime-local inputs. */
export function toEventLocalInput(iso, tz = "America/Phoenix") {
  const d = parseAsUTC(iso);
  if (!d || isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** "YYYY-MM-DDTHH:MM" on the event's clock -> UTC ISO string. */
export function fromEventLocalInput(val, tz = "America/Phoenix") {
  if (!val) return "";
  const want = new Date(val + ":00Z").getTime();
  if (isNaN(want)) return "";
  let utc = want;
  // the offset depends on the answer around a clock change, so correct twice
  for (let i = 0; i < 2; i++) utc += want - new Date(toEventLocalInput(new Date(utc).toISOString(), tz) + ":00Z").getTime();
  return new Date(utc).toISOString();
}

/**
 * Returns the timezone abbreviation for a given IANA tz string and date.
 * A zone without one gives its offset, e.g. "GMT-3".
 */
export function getTzAbbr(tz, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(date);
    return parts.find(p => p.type === "timeZoneName")?.value || tz;
  } catch {
    return tz;
  }
}


/**
 * Format a UTC ISO string as a time string in the event's timezone.
 * e.g. "14:35 MST"
 */
export function formatEventTime(isoStr, tz = "America/Phoenix", showTz = true) {
  if (!isoStr) return "—";
  const date = parseAsUTC(isoStr);
  if (!date || isNaN(date.getTime())) return isoStr;
  const timeStr = date.toLocaleTimeString("en-US", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  if (!showTz) return timeStr;
  return `${timeStr} ${getTzAbbr(tz, date)}`;
}

/**
 * Format a UTC ISO string as a full date+time string in the event's timezone.
 * e.g. "Apr 15 14:35 MST"
 */
export function formatEventDateTime(isoStr, tz = "America/Phoenix", showTz = true) {
  if (!isoStr) return "—";
  const date = parseAsUTC(isoStr);
  if (!date || isNaN(date.getTime())) return isoStr;
  const dateStr = date.toLocaleDateString("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
  });
  const timeStr = date.toLocaleTimeString("en-US", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  if (!showTz) return `${dateStr} ${timeStr}`;
  return `${dateStr} ${timeStr} ${getTzAbbr(tz, date)}`;
}

/**
 * Format a UTC ISO string as a short date in the event's timezone.
 * e.g. "Apr 15"
 */
export function formatEventDate(isoStr, tz = "America/Phoenix") {
  if (!isoStr) return "—";
  const date = parseAsUTC(isoStr);
  if (!date || isNaN(date.getTime())) return isoStr;
  return date.toLocaleDateString("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** "Sat Apr 3, 18:30" on the event's clock. */
export function formatEventDay(isoStr, tz = "America/Phoenix") {
  const date = isoStr ? parseAsUTC(isoStr) : null;
  if (!date || isNaN(date.getTime())) return "";
  const part = (o) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(date);
  return `${part({ weekday: "short" })} ${part({ month: "short", day: "numeric" })}, ${toEventLocalInput(isoStr, tz).slice(11)}`;
}
/** "Sat Apr 3, 18:30 → Sun Apr 4, 02:00". An end on the same day is only a time. */
export function formatEventSpan(start, end, tz = "America/Phoenix") {
  const from = formatEventDay(start, tz), to = formatEventDay(end, tz), day = (x) => x.split(",")[0], sameDay = from && to && toEventLocalInput(start, tz).slice(0, 10) === toEventLocalInput(end, tz).slice(0, 10);
  if (!from && !to) return "";
  if (!from) return `until ${to}`;
  return to ? `${from} → ${sameDay ? to.slice(day(to).length + 2) : to}` : `from ${from}`;
}
