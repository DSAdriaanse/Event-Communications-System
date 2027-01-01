/// <reference path="../pb_data/types.d.ts" />
//
// races.station_max_min: who is in a station for longer than this (minutes, 0 = default, 240) goes on the list to check. No clock runs for
// somebody in a station, so an OUT that nobody logged would hide a runner for good.

migrate((app) => {
  const races = app.findCollectionByNameOrId("races");
  races.fields.add(new NumberField({ name: "station_max_min", min: 0, max: 4320, onlyInt: true }));
  app.save(races);
}, (app) => {
  const races = app.findCollectionByNameOrId("races");
  races.fields.removeByName("station_max_min");
  app.save(races);
});
