/// <reference path="../pb_data/types.d.ts" />
//
// changes: what was edited or deleted afterwards in the event log, the bib entries and the resource requests.
// Written by lib/changes.js only, read by admins, never changed. Goes when its event is deleted.

migrate((app) => {
  const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"';
  app.save(new Collection({
    type: "base", name: "changes",
    listRule: ADMIN, viewRule: ADMIN, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "id", type: "text", system: true, primaryKey: true, required: true, min: 15, max: 15, pattern: "^[a-z0-9]+$", autogeneratePattern: "[a-z0-9]{15}" },
      { name: "event_id", type: "relation", collectionId: app.findCollectionByNameOrId("events").id, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "collection", type: "text", max: 60 },
      { name: "record_id", type: "text", max: 40 },
      { name: "action", type: "text", max: 20 },
      { name: "before", type: "json", maxSize: 2000000 },
      { name: "after", type: "json", maxSize: 2000000 },
      { name: "by", type: "text", max: 40 },
      { name: "login", type: "text", max: 255 },
      { name: "at", type: "text", max: 40 },
    ],
    indexes: ["CREATE INDEX idx_changes_event ON changes (event_id, at)"],
  }));
}, (app) => { app.delete(app.findCollectionByNameOrId("changes")); });
