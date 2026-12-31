// Is a station online, offline or on the radio? Pure. seen, radio: see pb_hooks/lib/links.js.
const MIN = 60 * 1000;
export const BEAT_MS = MIN;
const GONE_MS = 2.5 * MIN;          // two reports in a row are missing
const OWN_MS = 1.5 * MIN;           // written down this soon after the device was last seen: may be the device's own last entry

/** null (never heard), or { is: "online" | "radio" | "offline", since: ms (last seen or last heard), by } */
export function linkOf(l, now) {
  const seen = Date.parse(l?.seen) || 0, radio = Date.parse(l?.radio) || 0;
  if (seen && now - seen < GONE_MS) return { is: "online", since: seen, by: l.by };
  if (radio && radio - seen > OWN_MS) return { is: "radio", since: radio, by: "" };
  return seen ? { is: "offline", since: seen, by: l.by } : null;
}

/** Lost this often in the last hour: it is there, but not to be relied on. */
export const SHAKY = 3;
/** For the Station Connectivity page: { internet: "live" | "intermittent" | "dead" | "never", since: ms, drops, heard: ms (0: never), how: "internet" | "radio" | "" } */
export function connectivity(l, now) {
  const seen = Date.parse(l?.seen) || 0, radio = Date.parse(l?.radio) || 0, live = seen > 0 && now - seen < GONE_MS;
  return {
    internet: !seen ? "never" : !live ? "dead" : (l.drops || 0) >= SHAKY ? "intermittent" : "live",
    since: live ? Date.parse(l.since) || seen : seen, drops: l?.drops || 0,
    heard: Math.max(seen, radio), how: !seen && !radio ? "" : radio > seen ? "radio" : "internet",
  };
}
/** Whether this person's device is still there. */
export const isThere = (p, now) => now - Date.parse(p.seen) < GONE_MS;
