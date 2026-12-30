/// <reference path="../pb_data/types.d.ts" />
//
// Log entries that ECS wrote itself about resource requests and bib checks looked like notes typed by net control. They are now
// "system_event", new ones as well (lib/changes.js, lib/tracking.js, pages/ResourceRequests.jsx).

const swap = (app, from, to) => app.db().newQuery(`UPDATE event_logs SET type = {:to} WHERE type = {:from} AND (substr(content, 1, 18) = {:a} OR substr(content, 1, 11) = {:b})`)
  .bind({ from, to, a: "[Resource Request]", b: "[Bib check]" }).execute();

migrate((app) => { swap(app, "note", "system_event"); }, (app) => { swap(app, "system_event", "note"); });
