/// <reference path="../pb_data/types.d.ts" />
//
// participants.leap: how many stops of the course have no entry of this bib, just before the last one it reached. From 2 on the server looks
// whether those stations logged others at the time (lib/tracking.js, skipped): then it is probably a wrong bib, and not that runner.
// The index is for that question.

migrate((app) => {
  const p = app.findCollectionByNameOrId("participants");
  p.fields.add(new NumberField({ name: "leap", min: 0, onlyInt: true }));
  app.save(p);
  app.db().newQuery("CREATE INDEX IF NOT EXISTS idx_psu_station_time ON participant_status_updates (event_id, aide_station_id, timestamp)").execute();
  try {
    const tracking = require(`${__hooks}/lib/tracking.js`);
    app.findRecordsByFilter("participants", "race_id != '' && current_stop_id != ''", "", 0, 0).forEach((r) => tracking.recompute(app, r.id));
  } catch (err) { console.log("[ecs] skipped stations: existing bibs are worked out with their next entry:", String(err)); }
}, (app) => {
  app.db().newQuery("DROP INDEX IF EXISTS idx_psu_station_time").execute();
  const p = app.findCollectionByNameOrId("participants");
  p.fields.removeByName("leap");
  app.save(p);
});
