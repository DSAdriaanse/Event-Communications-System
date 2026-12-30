// Checks for the admin-managed integration settings kept in app_config (see migration 1760000200).
// Called from main.pb.js on create/update requests; throws a 400 the UI shows as a message.

/** Throws BadRequestError when an integration setting is not acceptable. */
function check(record) {
  const key = record.getString("key");
  const value = record.getString("value");

  if (key === "map_tiles" && value) {
    let cfg;
    try { cfg = JSON.parse(value); } catch (_) { throw new BadRequestError("Map settings are not valid JSON."); }
    const url = String((cfg && cfg.url) || "").trim();
    if (url) {
      if (!/^https?:\/\//i.test(url)) throw new BadRequestError("Tile URL must start with http:// or https://");
      if (!/\{z\}/.test(url) || !/\{x\}/.test(url) || !/\{y\}/.test(url)) {
        throw new BadRequestError("Tile URL must contain {z}, {x} and {y}.");
      }
    }
  }

  if (key === "branding" && value) {
    let b;
    try { b = JSON.parse(value); } catch (_) { throw new BadRequestError("Branding is not valid JSON."); }
    ["short", "org", "app", "app_short"].forEach((k) => {
      if (typeof b[k] !== "string" || b[k].length > 80 || /[\x00-\x1f]/.test(b[k])) throw new BadRequestError("A name is missing or longer than 80 characters.");
    });
    [["tagline", 200], ["area", 80]].forEach(([k, max]) => {
      if (b[k] !== undefined && (typeof b[k] !== "string" || b[k].length > max)) throw new BadRequestError(`The ${k} is longer than ${max} characters.`);
    });
    // everybody loads this before signing in, so only a real, small picture
    if (b.logo && (typeof b.logo !== "string" || b.logo.length > 400000 || !/^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(b.logo))) throw new BadRequestError("The logo must be a PNG of at most 300 kB.");
  }

  if (key === "lists") throw new BadRequestError("Lists are saved with /api/ecs/lists.");

  if (key === "sidebar" && value) {
    let list;
    try { list = JSON.parse(value); } catch (_) { list = null; }
    const ok = Array.isArray(list) && list.length > 0 && list.length <= 12 && value.length < 20000
      && list.every((g) => g && typeof g.label === "string" && g.label.trim() && g.label.length <= 40 && Array.isArray(g.items) && g.items.every((p) => typeof p === "string"));
    if (!ok) throw new BadRequestError("Every section needs a name of at most 40 characters, and there can be 12.");
  }

  if (key === "admin_pin" && value.trim().length < 4) throw new BadRequestError("The admin PIN needs at least 4 characters.");

  if (key === "aprs_api_key" && /\s/.test(value.trim())) {
    throw new BadRequestError("The aprs.fi key must not contain spaces.");
  }
}

module.exports = { check };
