/// <reference path="../pb_data/types.d.ts" />
//
// Admin-managed integration settings, kept in app_config:
//   aprs_api_key   the aprs.fi API key. Admin only: event sessions cannot read it, and even admin
//                  sessions get it masked (see main.pb.js), so the key never reaches a browser.
//   map_tiles      JSON {url, key, darken, attribution}. Every session reads it, because each browser
//                  fetches the map tiles itself (so the tile key is visible to them, as with any web map).
// Only admins may create or change either (the existing create/update rules already say so).
// This migration only has to hide aprs_api_key from event sessions.

migrate((app) => {
  const AUTH = '@request.auth.id != ""';
  const ADMIN = '@request.auth.role = "admin"';
  const READ = `${AUTH} && (${ADMIN} || (key != "admin_pin" && key != "aprs_last_run" && key != "aprs_api_key"))`;
  const cfg = app.findCollectionByNameOrId("app_config");
  cfg.listRule = READ;
  cfg.viewRule = READ;
  app.save(cfg);
}, (app) => {
  const AUTH = '@request.auth.id != ""';
  const ADMIN = '@request.auth.role = "admin"';
  const READ = `${AUTH} && (${ADMIN} || (key != "admin_pin" && key != "aprs_last_run"))`;
  const cfg = app.findCollectionByNameOrId("app_config");
  cfg.listRule = READ;
  cfg.viewRule = READ;
  app.save(cfg);
});
