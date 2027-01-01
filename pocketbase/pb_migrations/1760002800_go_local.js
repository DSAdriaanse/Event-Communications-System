/// <reference path="../pb_data/types.d.ts" />
//
// Working on the backup server while the main server is gone (lib/backup.js).
//   events.backup_primary   on the main server: the key of the backup server where net control goes on. Only admins set it
//   backup_copies           local_at, local_by: net control works here since. base: the copy it started from (backup_older)
//                           primary, mine: which server is meant for it, and whether that is this one. source: "follow" when the copy is from the server where net control works
//   backup_older.kind       "" a copy, "base" what net control started from, "work" net control's work that was not brought back

migrate((app) => {
  const AT = "@request.body.backup:isset = false", events = app.findCollectionByNameOrId("events"), text = (name, max) => new TextField({ name, max });
  events.fields.add(text("backup_primary", 40));
  if (events.updateRule.indexOf(AT) < 0) throw new Error("events: unexpected update rule");
  events.updateRule = events.updateRule.replace(AT, `${AT} && @request.body.backup_primary:isset = false`);
  app.save(events);
  const copies = app.findCollectionByNameOrId("backup_copies");
  [text("local_at", 40), text("local_by", 100), text("base", 40), text("primary", 100), new BoolField({ name: "mine" }), text("source", 20)].forEach((f) => copies.fields.add(f));
  app.save(copies);
  const older = app.findCollectionByNameOrId("backup_older");
  older.fields.add(text("kind", 20));
  app.save(older);
}, (app) => {
  const events = app.findCollectionByNameOrId("events");
  events.updateRule = events.updateRule.replace(" && @request.body.backup_primary:isset = false", "");
  events.fields.removeByName("backup_primary");
  app.save(events);
  const copies = app.findCollectionByNameOrId("backup_copies");
  ["local_at", "local_by", "base", "primary", "mine", "source"].forEach((f) => copies.fields.removeByName(f));
  app.save(copies);
  const older = app.findCollectionByNameOrId("backup_older");
  older.fields.removeByName("kind");
  app.save(older);
});
