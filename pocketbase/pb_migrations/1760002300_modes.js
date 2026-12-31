/// <reference path="../pb_data/types.d.ts" />
//
//   events.module_access    { page: { nco, operator, crew } } with "off" | "read" | "modify" (app/src/lib/modules.js); empty: the standard table.
//                           Only admins set it. It arranges the pages, it is not a right: everybody on an event is trusted
//   operators.default_mode  "nco" | "operator" | "crew": what somebody starts with who chooses this callsign
//   races                   net control can set races up too, with the event's own sign-in


migrate((app) => {
  const EVENT = "@request.body.disabled_modules:isset = false", ADD = " && @request.body.module_access:isset = false";
  const MINE = '@request.auth.id != "" && (@request.auth.role = "admin" || event_id = @request.auth.event_id)';
  const events = app.findCollectionByNameOrId("events");
  events.fields.add(new JSONField({ name: "module_access", maxSize: 20000 }));
  if (events.updateRule.indexOf(EVENT) < 0) throw new Error("events: unexpected update rule");
  events.updateRule = events.updateRule.replace(EVENT, EVENT + ADD);
  app.save(events);
  const operators = app.findCollectionByNameOrId("operators");
  operators.fields.add(new TextField({ name: "default_mode", max: 20 }));
  app.save(operators);
  const races = app.findCollectionByNameOrId("races");
  races.createRule = '@request.auth.id != "" && (@request.auth.role = "admin" || @request.body.event_id = @request.auth.event_id)';
  races.updateRule = `${MINE} && (@request.body.event_id:isset = false || @request.body.event_id = event_id)`;
  races.deleteRule = MINE;
  app.save(races);
}, (app) => {
  const events = app.findCollectionByNameOrId("events"), ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"';
  events.updateRule = events.updateRule.replace(" && @request.body.module_access:isset = false", "");
  events.fields.removeByName("module_access");
  app.save(events);
  const operators = app.findCollectionByNameOrId("operators");
  operators.fields.removeByName("default_mode");
  app.save(operators);
  const races = app.findCollectionByNameOrId("races");
  races.createRule = ADMIN; races.deleteRule = ADMIN;
  races.updateRule = `${ADMIN} && (@request.body.event_id:isset = false || @request.body.event_id = event_id)`;
  app.save(races);
});
