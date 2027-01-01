/// <reference path="../pb_data/types.d.ts" />
//
// A second ECS that keeps a copy of events (lib/backup.js).
//   events.backup      on the main server: the backup server may copy this event. Only admins set it
//   backup_settings    what an admin set up, and how the last round went. No rules: only the server reads it
//   backup_copies      on the backup server: the events that are a copy. Nobody can change those there
//   backup_older       on the backup server: the last copies of each, as they came. No rules

migrate((app) => {
  const AT = "@request.body.module_access:isset = false", events = app.findCollectionByNameOrId("events");
  events.fields.add(new BoolField({ name: "backup" }));
  if (events.updateRule.indexOf(AT) < 0) throw new Error("events: unexpected update rule");
  events.updateRule = events.updateRule.replace(AT, `${AT} && @request.body.backup:isset = false`);
  app.save(events);
  const text = (name, max) => ({ name, type: "text", max });
  app.save(new Collection({ type: "base", name: "backup_settings", fields: [{ ...text("key", 40), required: true }, text("value", 200000)], indexes: ["CREATE UNIQUE INDEX idx_backup_settings ON backup_settings (key)"] }));
  const MINE = '@request.auth.id != "" && (@request.auth.role = "admin" || event_id = @request.auth.event_id)';
  app.save(new Collection({ type: "base", name: "backup_copies", listRule: MINE, viewRule: MINE, indexes: ["CREATE UNIQUE INDEX idx_backup_copies ON backup_copies (event_id)"], fields: [
    { ...text("event_id", 40), required: true }, text("name", 500), text("at", 40), text("copied_at", 40), text("digest", 100), text("state", 20), text("why", 1000), { name: "records", type: "number" }, { name: "allowed", type: "bool" },
  ] }));
  app.save(new Collection({ type: "base", name: "backup_older", indexes: ["CREATE INDEX idx_backup_older ON backup_older (event_id, at)"], fields: [
    { ...text("event_id", 40), required: true }, text("at", 40), { name: "records", type: "number" }, { name: "files", type: "json", maxSize: 5000000 }, text("data", 500000000),
  ] }));
}, (app) => {
  ["backup_older", "backup_copies", "backup_settings"].forEach((n) => app.delete(app.findCollectionByNameOrId(n)));
  const events = app.findCollectionByNameOrId("events");
  events.updateRule = events.updateRule.replace(" && @request.body.backup:isset = false", "");
  events.fields.removeByName("backup");
  app.save(events);
});
