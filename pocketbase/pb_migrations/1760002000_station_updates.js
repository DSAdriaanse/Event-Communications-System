/// <reference path="../pb_data/types.d.ts" />
//
//   station_updates   what net control sent to a station that has no internet (app/src/lib/update.js). number counts per station; base is the
//                     update it starts from (0: it has everything); state is all that the station knows once it has this one, so that the
//                     next one can hold only what changed; lines is the text, to send it or some of its lines again
//   relay_forms       missing: the lines of a message that had not arrived yet when it was saved ("2,5"); have: the last update that the
//                     station had when it made the message

migrate((app) => {
  const events = app.findCollectionByNameOrId("events").id, stations = app.findCollectionByNameOrId("aide_stations").id;
  const OWN = '@request.auth.id != "" && (@request.auth.role = "admin" || event_id = @request.auth.event_id)';
  app.save(new Collection({
    type: "base", name: "station_updates", listRule: OWN, viewRule: OWN,           // written by the server only
    fields: [
      { name: "event_id", type: "relation", collectionId: events, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "station_id", type: "relation", collectionId: stations, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "number", type: "number", min: 1, onlyInt: true, required: true },
      { name: "base", type: "number", min: 0, onlyInt: true },
      { name: "at", type: "text", max: 40 },
      { name: "by", type: "text", max: 255 },
      { name: "lines", type: "json", maxSize: 1000000 },
      { name: "state", type: "json", maxSize: 1000000 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_station_updates_number ON station_updates (station_id, number)", "CREATE INDEX idx_station_updates_event ON station_updates (event_id)"],
  }));
  const forms = app.findCollectionByNameOrId("relay_forms");
  forms.fields.add(new TextField({ name: "missing", max: 2000 }));
  forms.fields.add(new NumberField({ name: "have", min: 0, onlyInt: true }));
  app.save(forms);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("station_updates"));
  const forms = app.findCollectionByNameOrId("relay_forms");
  ["missing", "have"].forEach((f) => forms.fields.removeByName(f));
  app.save(forms);
});
