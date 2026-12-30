/// <reference path="../pb_data/types.d.ts" />
//
// Closing gates, and entries that cannot be right.
//   races         fast_mph: faster than this between two stations and an entry is questioned (0 = 2.5 x the expected pace, or 12 mph)
//                 gate_mph, finish_mph: the fastest anybody can reasonably go to the next closing gate, and to the finish
//                 with rest included (0 = nobody is called behind)
//   participants  odd_id, odd_flag: their last entry, when it does not fit
//                 missed_gates: ids of stops they reached after closing time, comma-separated
//   participant_status_updates  + check status "Race notified"
// The Runner Watch page is called Bib Watch from here on.

migrate((app) => {
  const races = app.findCollectionByNameOrId("races");
  races.fields.getByName("baseline_mph").max = 2000;
  ["fast_mph", "gate_mph", "finish_mph"].forEach((name) => races.fields.add(new NumberField({ name, min: 0, max: 2000 })));
  app.save(races);

  const p = app.findCollectionByNameOrId("participants");
  p.fields.add(new TextField({ name: "odd_id", max: 40 }));
  p.fields.add(new TextField({ name: "odd_flag", max: 40 }));
  p.fields.add(new TextField({ name: "missed_gates", max: 5000 }));
  app.save(p);

  const u = app.findCollectionByNameOrId("participant_status_updates");
  u.fields.getByName("check_status").values = ["Checking", "Seems OK", "Resting", "No contact", "Needs help", "Search started", "Race notified", "Resolved"];
  app.save(u);

  app.db().newQuery(`UPDATE events SET disabled_modules = replace(disabled_modules, '"RunnerWatch"', '"BibWatch"') WHERE disabled_modules LIKE '%"RunnerWatch"%'`).execute();

  try {
    const tracking = require(`${__hooks}/lib/tracking.js`);
    app.findRecordsByFilter("participants", "race_id != ''", "", 0, 0).forEach((r) => tracking.recompute(app, r.id));
  } catch (err) { console.log("[ecs] bib watch: existing bibs are worked out with their next entry:", String(err)); }
}, (app) => {
  app.db().newQuery("DELETE FROM participant_status_updates WHERE check_status = 'Race notified'").execute();
  app.db().newQuery(`UPDATE events SET disabled_modules = replace(disabled_modules, '"BibWatch"', '"RunnerWatch"') WHERE disabled_modules LIKE '%"BibWatch"%'`).execute();
  const u = app.findCollectionByNameOrId("participant_status_updates");
  u.fields.getByName("check_status").values = ["Checking", "Seems OK", "Resting", "No contact", "Needs help", "Search started", "Resolved"];
  app.save(u);
  const p = app.findCollectionByNameOrId("participants");
  ["odd_id", "odd_flag", "missed_gates"].forEach((f) => p.fields.removeByName(f));
  app.save(p);
  const races = app.findCollectionByNameOrId("races");
  races.fields.getByName("baseline_mph").max = 100;
  ["fast_mph", "gate_mph", "finish_mph"].forEach((f) => races.fields.removeByName(f));
  app.save(races);
});
