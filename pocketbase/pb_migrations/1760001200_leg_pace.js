/// <reference path="../pb_data/types.d.ts" />
//
// A bib's own pace is that of their last leg, and a race can be told not to use it.
//   races         pace_source: "Course" = everybody is projected at the race's expected pace, empty or "Own" = at their own once there is one
//   participants  pace_mph (existing) is now the last leg's; pace_from, pace_to: the miles that leg went from and to

migrate((app) => {
  const races = app.findCollectionByNameOrId("races");
  races.fields.add(new SelectField({ name: "pace_source", maxSelect: 1, values: ["Own", "Course"] }));
  app.save(races);
  const p = app.findCollectionByNameOrId("participants");
  ["pace_from", "pace_to"].forEach((name) => p.fields.add(new NumberField({ name, min: 0 })));
  app.save(p);
  try {
    const tracking = require(`${__hooks}/lib/tracking.js`);
    app.findRecordsByFilter("participants", "race_id != ''", "", 0, 0).forEach((r) => tracking.recompute(app, r.id));
  } catch (err) { console.log("[ecs] leg pace: existing bibs are worked out with their next entry:", String(err)); }
}, (app) => {
  const p = app.findCollectionByNameOrId("participants");
  ["pace_from", "pace_to"].forEach((f) => p.fields.removeByName(f));
  app.save(p);
  const races = app.findCollectionByNameOrId("races");
  races.fields.removeByName("pace_source");
  app.save(races);
});
