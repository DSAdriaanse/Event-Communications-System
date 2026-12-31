/// <reference path="../pb_data/types.d.ts" />
//
//   station_links   when a device with this station set was last connected (lib/links.js), and who it was. One per station

migrate((app) => {
  const events = app.findCollectionByNameOrId("events").id, stations = app.findCollectionByNameOrId("aide_stations").id;
  app.save(new Collection({
    type: "base", name: "station_links",                  // no rules: only the server reads and writes it
    fields: [
      { name: "event_id", type: "relation", collectionId: events, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "station_id", type: "relation", collectionId: stations, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "seen", type: "text", max: 40 },
      { name: "by", type: "text", max: 40 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_station_links_station ON station_links (station_id)", "CREATE INDEX idx_station_links_event ON station_links (event_id)"],
  }));
}, (app) => { app.delete(app.findCollectionByNameOrId("station_links")); });
