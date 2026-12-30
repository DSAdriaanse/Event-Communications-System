/// <reference path="../pb_data/types.d.ts" />
//
// Map overlay styling: waypoints get their own color and symbol, separate from the track color
// (event_overlays.color). Empty means "automatic": a symbol and color that contrast with the track color.
//   waypoint_color   "#rrggbb" or empty
//   waypoint_shape   diamond | circle | square | triangle, or empty

migrate((app) => {
  const col = app.findCollectionByNameOrId("event_overlays");
  if (!col.fields.getByName("waypoint_color")) col.fields.add(new TextField({ name: "waypoint_color", max: 20 }));
  if (!col.fields.getByName("waypoint_shape")) col.fields.add(new TextField({ name: "waypoint_shape", max: 20 }));
  app.save(col);
}, (app) => {
  const col = app.findCollectionByNameOrId("event_overlays");
  col.fields.removeByName("waypoint_color");
  col.fields.removeByName("waypoint_shape");
  app.save(col);
});
