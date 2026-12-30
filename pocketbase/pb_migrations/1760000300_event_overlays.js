/// <reference path="../pb_data/types.d.ts" />
//
// Map overlays: GPX / KML / KMZ files an operator uploads to the Event Map. The browser converts the file
// to simplified GeoJSON (tracks, routes, waypoints, areas) and stores that, one record per file.
//
//   event_overlays   event_id, name, source_file, color, geojson
//   aide_stations    + position_source "Waypoint" and waypoint_name: the position takes its coordinates
//                      from a waypoint (matched by name) in one of the event's overlays instead of typing GPS.
//
// Access follows the other event collections: admin = everything, an event session = its own event only.

migrate((app) => {
  const AUTH = '@request.auth.id != ""';
  const ADMIN = '@request.auth.role = "admin"';
  const SCOPED_READ = `${AUTH} && (${ADMIN} || event_id = @request.auth.event_id)`;
  const SCOPED_CREATE = `${AUTH} && (${ADMIN} || @request.body.event_id = @request.auth.event_id)`;
  const SCOPED_UPDATE = `${AUTH} && (${ADMIN} || (event_id = @request.auth.event_id && (@request.body.event_id:isset = false || @request.body.event_id = @request.auth.event_id)))`;

  const events = app.findCollectionByNameOrId("events");
  app.save(new Collection({
    type: "base",
    name: "event_overlays",
    listRule: SCOPED_READ, viewRule: SCOPED_READ,
    createRule: SCOPED_CREATE, updateRule: SCOPED_UPDATE, deleteRule: SCOPED_READ,
    fields: [
      {
        name: "id", type: "text", system: true, primaryKey: true, required: true,
        min: 15, max: 24, pattern: "^[a-z0-9]+$", autogeneratePattern: "[a-z0-9]{15}",
      },
      { name: "event_id", type: "relation", collectionId: events.id, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "name", type: "text", max: 200, required: true },
      { name: "source_file", type: "text", max: 255 },
      { name: "color", type: "text", max: 20 },
      { name: "geojson", type: "json", maxSize: 6000000 },
      { name: "created_date", type: "date" },
      { name: "updated_date", type: "date" },
      { name: "created_by", type: "text", max: 255 },
    ],
    indexes: ["CREATE INDEX idx_event_overlays_event ON event_overlays (event_id)"],
  }));

  const st = app.findCollectionByNameOrId("aide_stations");
  const src = st.fields.getByName("position_source");
  if (src.values.indexOf("Waypoint") === -1) src.values = src.values.concat(["Waypoint"]);
  if (!st.fields.getByName("waypoint_name")) st.fields.add(new TextField({ name: "waypoint_name", max: 255 }));
  app.save(st);
}, (app) => {
  const st = app.findCollectionByNameOrId("aide_stations");
  // stations that use a waypoint keep their coordinates; they just become Manual again
  app.findRecordsByFilter("aide_stations", "position_source = 'Waypoint'", "", 0, 0).forEach((r) => {
    r.set("position_source", "Manual");
    app.save(r);
  });
  const src = st.fields.getByName("position_source");
  src.values = src.values.filter((v) => v !== "Waypoint");
  st.fields.removeByName("waypoint_name");
  app.save(st);
  try { app.delete(app.findCollectionByNameOrId("event_overlays")); } catch (_) { /* already gone */ }
});
