/// <reference path="../pb_data/types.d.ts" />
//
// notify_settings: how this server sends e-mail and text messages (lib/notify.js). It holds the keys of those
// services, so it has no rules: only the server reads it, and it is not in event files or backup copies.

migrate((app) => {
  app.save(new Collection({ type: "base", name: "notify_settings", indexes: ["CREATE UNIQUE INDEX idx_notify_settings ON notify_settings (key)"],
    fields: [{ name: "key", type: "text", max: 40, required: true }, { name: "value", type: "text", max: 20000 }] }));
}, (app) => app.delete(app.findCollectionByNameOrId("notify_settings")));
