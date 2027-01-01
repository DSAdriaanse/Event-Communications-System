/// <reference path="../pb_data/types.d.ts" />
//
//   bulletin_acks   which station has which bulletin. how: "device" (ACK at the station), "voice" (net control read it on the air) or "text"
//                   (in a station update that the station says it has). One for each bulletin and station, with an id made from both, so that
//                   it is the same record when net control worked on the backup server. Written by lib/entries.js.
//   bulletins       withdrawn_at, withdrawn_by, withdrawn_why; replaced_by: id of the bulletin that took its place

migrate((app) => {
  const id = (name) => app.findCollectionByNameOrId(name).id;
  const OWN = '@request.auth.id != "" && (@request.auth.role = "admin" || event_id = @request.auth.event_id)';
  const link = (name, collectionId) => ({ name, type: "relation", collectionId, cascadeDelete: true, maxSelect: 1, required: true });
  app.save(new Collection({
    type: "base", name: "bulletin_acks", listRule: OWN, viewRule: OWN, deleteRule: OWN,
    fields: [link("event_id", id("events")), link("bulletin_id", id("bulletins")), link("station_id", id("aide_stations")),
      { name: "how", type: "text", max: 20 }, { name: "by", type: "text", max: 255 }, { name: "at", type: "text", max: 40 }],
    indexes: ["CREATE UNIQUE INDEX idx_bulletin_acks_one ON bulletin_acks (bulletin_id, station_id)", "CREATE INDEX idx_bulletin_acks_event ON bulletin_acks (event_id)"],
  }));
  const b = app.findCollectionByNameOrId("bulletins");
  [["withdrawn_at", 40], ["withdrawn_by", 255], ["withdrawn_why", 1000], ["replaced_by", 40]].forEach(([name, max]) => b.fields.add(new TextField({ name, max })));
  app.save(b);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("bulletin_acks"));
  const b = app.findCollectionByNameOrId("bulletins");
  ["withdrawn_at", "withdrawn_by", "withdrawn_why", "replaced_by"].forEach((f) => b.fields.removeByName(f));
  app.save(b);
});
