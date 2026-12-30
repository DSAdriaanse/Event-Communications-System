/// <reference path="../pb_data/types.d.ts" />
//
// events.pin becomes a hidden field: PocketBase then keeps it out of responses, filters and sorting for
// everybody but superusers. The app's admins still see and set it, through the hooks in main.pb.js.
// events.report_key (hidden) is the secret part of an event's report links; hooks fill and rotate it.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  events.fields.getByName("pin").hidden = true;
  if (!events.fields.getByName("report_key")) {
    events.fields.add(new TextField({ name: "report_key", max: 100, hidden: true }));
  }
  app.save(events);
}, (app) => {
  const events = app.findCollectionByNameOrId("events");
  events.fields.getByName("pin").hidden = false;
  events.fields.removeByName("report_key");
  app.save(events);
});
