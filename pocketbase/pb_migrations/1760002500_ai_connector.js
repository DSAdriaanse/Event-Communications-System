/// <reference path="../pb_data/types.d.ts" />
//
//   events.ai_key   in the address of the event's AI connector (lib/mcp.js). Empty: there is none. Hidden, only admins get it from the server

migrate((app) => {
  const c = app.findCollectionByNameOrId("events");
  c.fields.add(new TextField({ name: "ai_key", max: 100, hidden: true }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("events");
  c.fields.removeByName("ai_key");
  app.save(c);
});
