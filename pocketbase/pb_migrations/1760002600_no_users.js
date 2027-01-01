/// <reference path="../pb_data/types.d.ts" />
//
// PocketBase makes a collection "users" in every new database. ECS does not use it: it signs in with PINs (ecs_users).

migrate((app) => {
  let c;
  try { c = app.findCollectionByNameOrId("users"); } catch (_) { return; }      // taken away by hand
  app.delete(c);
}, () => { /* not needed again */ });
