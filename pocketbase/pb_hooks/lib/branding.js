// Name and logo of the organization that runs this ECS, set under ECS Configuration (app_config "branding"). The app has the
// same defaults in app/src/lib/site.js.
const DEFAULTS = { short: "SWCRS", org: "Southwest Community Radio System", app: "Event Communications System", app_short: "ECS", tagline: "Integrated communications management tool for events: operators, stations, frequencies, and real-time traffic.", area: "AZ / NM", logo: "" };

function stored(key) {
  try { return JSON.parse($app.findFirstRecordByFilter("app_config", "key = {:k}", { k: key }).getString("value") || "null"); } catch (_) { return null; }
}

/** A name that was never set is the default; one that was emptied on purpose stays empty. */
function get() {
  const b = stored("branding") || {}, out = {};
  Object.keys(DEFAULTS).forEach((k) => { out[k] = typeof b[k] === "string" ? b[k] : DEFAULTS[k]; });
  return out;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** "SWCRS Event Communications System", ready for HTML. */
const suite = () => { const b = get(); return esc(`${b.short} ${b.app}`.trim()); };
/** The short name, or the long one: who a message is from. */
const who = () => { const b = get(); return b.short || b.org || b.app || "ECS"; };

/** What everybody may know, also before signing in: names, logo, and the sections of the sidebar. */
const site = () => ({ branding: get(), sidebar: stored("sidebar"), lists: require(`${__hooks}/lib/lists.js`).all() });

module.exports = { get, suite, who, esc, site };
