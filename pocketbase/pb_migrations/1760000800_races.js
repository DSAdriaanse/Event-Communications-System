/// <reference path="../pb_data/types.d.ts" />
//
// Races: groups of participants that share an event but have their own start and course.
//   races         name, short label, color, start time
//   race_stops    a race's course in order. A stop is one VISIT to a station, so a station that is passed
//                 more than once (laps, out-and-back) has one stop per visit, each with its own mile and cutoff.
//   participants  + race_id
// Admins set races up; everybody on the event can read them. Stops are only written through
// POST /api/ecs/course, which saves a whole course at once (see lib/races.js).

migrate((app) => {
  const AUTH = '@request.auth.id != ""';
  const ADMIN = '@request.auth.role = "admin"';
  const READ = `${AUTH} && (${ADMIN} || event_id = @request.auth.event_id)`;
  const ID = {
    name: "id", type: "text", system: true, primaryKey: true, required: true,
    min: 15, max: 24, pattern: "^[a-z0-9]+$", autogeneratePattern: "[a-z0-9]{15}",
  };
  const AUDIT = [
    { name: "created_date", type: "date" },
    { name: "updated_date", type: "date" },
    { name: "created_by", type: "text", max: 255 },
  ];
  const rel = (name, col, cascadeDelete, required) => ({ name, type: "relation", collectionId: app.findCollectionByNameOrId(col).id, cascadeDelete, maxSelect: 1, required });

  app.save(new Collection({
    type: "base", name: "races",
    listRule: READ, viewRule: READ,
    createRule: `${AUTH} && ${ADMIN}`,
    updateRule: `${AUTH} && ${ADMIN} && (@request.body.event_id:isset = false || @request.body.event_id = event_id)`,
    deleteRule: `${AUTH} && ${ADMIN}`,
    fields: [
      ID, rel("event_id", "events", true, true),
      { name: "name", type: "text", max: 200, required: true },
      { name: "label", type: "text", max: 12 },
      { name: "color", type: "text", max: 7, pattern: "^#[0-9a-fA-F]{6}$" },
      { name: "start_time", type: "text", max: 40 },
      { name: "sort_order", type: "number" },
      ...AUDIT,
    ],
    indexes: ["CREATE INDEX idx_races_event ON races (event_id)"],
  }));

  app.save(new Collection({
    type: "base", name: "race_stops",
    listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      ID, rel("event_id", "events", true, true), rel("race_id", "races", true, true), rel("station_id", "aide_stations", true, true),
      { name: "position", type: "number" },
      { name: "mile", type: "number", min: 0 },
      { name: "cutoff", type: "text", max: 40 },
      ...AUDIT,
    ],
    indexes: ["CREATE INDEX idx_race_stops_race ON race_stops (race_id, position)"],
  }));

  const p = app.findCollectionByNameOrId("participants");
  p.fields.add(new RelationField({ name: "race_id", collectionId: app.findCollectionByNameOrId("races").id, cascadeDelete: false, maxSelect: 1 }));
  app.save(p);
}, (app) => {
  const p = app.findCollectionByNameOrId("participants");
  p.fields.removeByName("race_id");
  app.save(p);
  app.delete(app.findCollectionByNameOrId("race_stops"));
  app.delete(app.findCollectionByNameOrId("races"));
});
