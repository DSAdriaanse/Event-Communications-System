/// <reference path="../pb_data/types.d.ts" />
//
//   station_links   since: when the connection that is there now, or was there last, began; drops: how often the device lost it in the last hour;
//                   people: { callsign, or "" without one: { first, seen } }, who was signed in there

migrate((app) => {
  const c = app.findCollectionByNameOrId("station_links");
  c.fields.add(new TextField({ name: "since", max: 40 }));
  c.fields.add(new NumberField({ name: "drops", min: 0, onlyInt: true }));
  c.fields.add(new JSONField({ name: "people", maxSize: 20000 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("station_links");
  ["since", "drops", "people"].forEach((f) => c.fields.removeByName(f));
  app.save(c);
});
