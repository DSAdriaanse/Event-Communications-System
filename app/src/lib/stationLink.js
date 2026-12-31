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
