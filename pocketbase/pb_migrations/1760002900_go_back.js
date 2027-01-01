/// <reference path="../pb_data/types.d.ts" />
//
// Bringing net control's work back to the main server (lib/backup.js, lib/merge.js).
//   backup_copies.package   the work that was sent and not confirmed yet. after: the last one that the main server took, when net control went on here
//   backup_older.kind       also "sent", as it was when it was sent, and on the main server "before", the event before the work came in

migrate((app) => {
  const copies = app.findCollectionByNameOrId("backup_copies");
  ["package", "after"].forEach((name) => copies.fields.add(new TextField({ name, max: 40 })));
  app.save(copies);
}, (app) => {
  const copies = app.findCollectionByNameOrId("backup_copies");
  ["package", "after"].forEach((name) => copies.fields.removeByName(name));
  app.save(copies);
});
