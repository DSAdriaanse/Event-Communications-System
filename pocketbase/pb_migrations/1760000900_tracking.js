/// <reference path="../pb_data/types.d.ts" />
//
// Runner tracking. The server works out where a runner is from the sightings (see lib/tracking.js).
//   events                      tracking: "Seen" (one tap per station, the default) or "InOut" (in and out times)
//   races                       baseline_mph: expected pace, used to tell a second visit from a double entry
//   participants                current_stop_id: the furthest stop of their course they were matched to
//                               last_sighting_type: In, Out, Seen ... at the current location
//                               bib_key: event + bib, unique. Bibs that were already double keep an empty key
//                               until somebody merges them.
//   participant_status_updates  + types In and Out
//                               stop_id: the visit it was matched to; stop_fixed: chosen by a person
//                               flag: why it could not be matched
//                               client_id: made up by the device, so sending twice cannot record twice

migrate((app) => {
  const ev = app.findCollectionByNameOrId("events");
  ev.fields.add(new SelectField({ name: "tracking", values: ["Seen", "InOut"], maxSelect: 1 }));
  app.save(ev);

  const races = app.findCollectionByNameOrId("races");
  races.fields.add(new NumberField({ name: "baseline_mph", min: 0, max: 100 }));
  app.save(races);

  const stops = app.findCollectionByNameOrId("race_stops").id;
  const p = app.findCollectionByNameOrId("participants");
  p.fields.add(new RelationField({ name: "current_stop_id", collectionId: stops, cascadeDelete: false, maxSelect: 1 }));
  p.fields.add(new TextField({ name: "last_sighting_type", max: 20 }));
  p.fields.add(new TextField({ name: "bib_key", max: 200, hidden: true }));
  app.save(p);

  const u = app.findCollectionByNameOrId("participant_status_updates");
  u.fields.getByName("update_type").values = ["Seen", "In", "Out", "DNS", "DNF", "Completed", "Comment", "Withdrawn"];
  u.fields.add(new RelationField({ name: "stop_id", collectionId: stops, cascadeDelete: false, maxSelect: 1 }));
  u.fields.add(new BoolField({ name: "stop_fixed" }));
  u.fields.add(new TextField({ name: "flag", max: 40 }));
  u.fields.add(new TextField({ name: "client_id", max: 64 }));
  u.indexes = [...u.indexes, "CREATE UNIQUE INDEX idx_psu_client ON participant_status_updates (event_id, client_id) WHERE client_id != ''"];
  app.save(u);

  // the oldest record of each bib gets the key
  app.db().newQuery(`UPDATE participants SET bib_key = event_id || ':' || upper(trim(bib_number))
    WHERE rowid IN (SELECT min(rowid) FROM participants GROUP BY event_id, upper(trim(bib_number)))`).execute();
  const p2 = app.findCollectionByNameOrId("participants");
  p2.indexes = [...p2.indexes, "CREATE UNIQUE INDEX idx_participants_bib_key ON participants (bib_key) WHERE bib_key != ''"];
  app.save(p2);
}, (app) => {
  const p = app.findCollectionByNameOrId("participants");
  p.indexes = p.indexes.filter((i) => !i.includes("idx_participants_bib_key"));
  ["current_stop_id", "last_sighting_type", "bib_key"].forEach((f) => p.fields.removeByName(f));
  app.save(p);
  app.db().newQuery("UPDATE participant_status_updates SET update_type = 'Seen' WHERE update_type IN ('In', 'Out')").execute();
  const u = app.findCollectionByNameOrId("participant_status_updates");
  u.indexes = u.indexes.filter((i) => !i.includes("idx_psu_client"));
  u.fields.getByName("update_type").values = ["Seen", "DNS", "DNF", "Completed", "Comment", "Withdrawn"];
  ["stop_id", "stop_fixed", "flag", "client_id"].forEach((f) => u.fields.removeByName(f));
  app.save(u);
  const races = app.findCollectionByNameOrId("races");
  races.fields.removeByName("baseline_mph");
  app.save(races);
  const ev = app.findCollectionByNameOrId("events");
  ev.fields.removeByName("tracking");
  app.save(ev);
});
