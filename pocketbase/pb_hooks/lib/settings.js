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

  if (key === "aprs_api_key" && /\s/.test(value.trim())) {
    throw new BadRequestError("The aprs.fi key must not contain spaces.");
  }
}

module.exports = { check };
