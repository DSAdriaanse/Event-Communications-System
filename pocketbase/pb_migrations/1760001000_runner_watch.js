/// <reference path="../pb_data/types.d.ts" />
//
// Late and overdue runners. The server keeps the facts (lib/tracking.js); the page compares them with the clock (app/src/lib/watch.js).
//   races         late_min, overdue_min: minutes after the expected arrival (0 = default, 45 and 60)
//                 margin_pct: or this share of the expected time, if that is longer (0 = not used)
//                 check_min: how long "Checked, seems OK" lasts (0 = default, 60)
//   participants  pace_mph: average over the race so far, without the time in stations
//                 clock_start, clock_mile: when and where they set off for the next station
//                 in_since: they are in a station since then, and no clock runs
//                 check_*: the check that counts now
//   participant_status_updates  + type Check, with check_status, check_until and the mile they were seen at

migrate((app) => {
  const races = app.findCollectionByNameOrId("races");
  ["late_min", "overdue_min", "check_min"].forEach((name) => races.fields.add(new NumberField({ name, min: 0, max: 1440, onlyInt: true })));
  races.fields.add(new NumberField({ name: "margin_pct", min: 0, max: 500 }));
  app.save(races);

  const p = app.findCollectionByNameOrId("participants");
  p.fields.add(new NumberField({ name: "pace_mph", min: 0 }));
  p.fields.add(new NumberField({ name: "clock_mile", min: 0 }));
  ["clock_start", "in_since", "check_status", "check_until", "check_at"].forEach((name) => p.fields.add(new TextField({ name, max: 40 })));
  p.fields.add(new TextField({ name: "check_by", max: 255 }));
  p.fields.add(new TextField({ name: "check_comment", max: 2000 }));
  app.save(p);

  const u = app.findCollectionByNameOrId("participant_status_updates");
  u.fields.getByName("update_type").values = ["Seen", "In", "Out", "DNS", "DNF", "Completed", "Comment", "Withdrawn", "Check"];
  u.fields.add(new SelectField({ name: "check_status", maxSelect: 1, values: ["Checking", "Seems OK", "Resting", "No contact", "Needs help", "Search started", "Resolved"] }));
  u.fields.add(new TextField({ name: "check_until", max: 40 }));
  u.fields.add(new NumberField({ name: "mile", min: 0 }));
  app.save(u);

  // runners who are already on a course
  try {
    const tracking = require(`${__hooks}/lib/tracking.js`);
    app.findRecordsByFilter("participants", "race_id != ''", "", 0, 0).forEach((r) => tracking.recompute(app, r.id));
  } catch (err) { console.log("[ecs] runner watch: existing runners are worked out with their next entry:", String(err)); }
}, (app) => {
  app.db().newQuery("DELETE FROM participant_status_updates WHERE update_type = 'Check'").execute();
  const u = app.findCollectionByNameOrId("participant_status_updates");
  u.fields.getByName("update_type").values = ["Seen", "In", "Out", "DNS", "DNF", "Completed", "Comment", "Withdrawn"];
  ["check_status", "check_until", "mile"].forEach((f) => u.fields.removeByName(f));
  app.save(u);
  const p = app.findCollectionByNameOrId("participants");
  ["pace_mph", "clock_mile", "clock_start", "in_since", "check_status", "check_until", "check_at", "check_by", "check_comment"].forEach((f) => p.fields.removeByName(f));
  app.save(p);
  const races = app.findCollectionByNameOrId("races");
  ["late_min", "overdue_min", "check_min", "margin_pct"].forEach((f) => races.fields.removeByName(f));
  app.save(races);
});
