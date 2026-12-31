/// <reference path="../pb_data/types.d.ts" />
//
// Turn individual tracks of an overlay off: event_overlays.hidden_tracks is a JSON array of track keys
// (same keys as track_colors). Shared by everyone on the event, like the colors.

migrate((app) => {
  const col = app.findCollectionByNameOrId("event_overlays");
  if (!col.fields.getByName("hidden_tracks")) col.fields.add(new JSONField({ name: "hidden_tracks", maxSize: 200000 }));
  app.save(col);
}, (app) => {
  const col = app.findCollectionByNameOrId("event_overlays");
  col.fields.removeByName("hidden_tracks");
  app.save(col);
});
