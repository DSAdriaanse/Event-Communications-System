/// <reference path="../pb_data/types.d.ts" />
//
// Per-track colors: event_overlays.track_colors is a JSON object { "<track key>": "#rrggbb" }.
// A track without an entry is drawn in the overlay's own color (event_overlays.color).
// The key is the track's name when that name is unique in the file, otherwise "#<position in the file>".

migrate((app) => {
  const col = app.findCollectionByNameOrId("event_overlays");
  if (!col.fields.getByName("track_colors")) col.fields.add(new JSONField({ name: "track_colors", maxSize: 200000 }));
  app.save(col);
}, (app) => {
  const col = app.findCollectionByNameOrId("event_overlays");
  col.fields.removeByName("track_colors");
  app.save(col);
});
