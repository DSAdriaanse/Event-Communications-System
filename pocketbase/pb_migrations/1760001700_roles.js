/// <reference path="../pb_data/types.d.ts" />
//
//   operators     role: who somebody is, from the same list as the role on an assignment (lib/lists.js)
//   assignments   "Net Control" is now "Net Control Operator", as that list has it
// The lists themselves are edited under ECS Configuration, which also changes what these fields accept.

const ROLES = ["Station Operator", "Net Control Operator", "Aide Station Captain", "Aide Station Volunteer", "Logistics", "Liaison", "Floater", "Backup"];
const OLD = ["Net Control", "Station Operator", "Liaison", "Floater", "Backup"];

migrate((app) => {
  const op = app.findCollectionByNameOrId("operators");
  op.fields.add(new SelectField({ name: "role", maxSelect: 1, values: ROLES }));
  app.save(op);
  const as = app.findCollectionByNameOrId("assignments");
  as.fields.getByName("role").values = ROLES;
  app.save(as);
  app.db().newQuery("UPDATE assignments SET role = 'Net Control Operator' WHERE role = 'Net Control'").execute();
}, (app) => {
  app.db().newQuery("UPDATE assignments SET role = 'Net Control' WHERE role = 'Net Control Operator'").execute();
  app.db().newQuery("UPDATE assignments SET role = 'Station Operator' WHERE role != '' AND role NOT IN ('Net Control', 'Station Operator', 'Liaison', 'Floater', 'Backup')").execute();
  const as = app.findCollectionByNameOrId("assignments");
  as.fields.getByName("role").values = OLD;
  app.save(as);
  const op = app.findCollectionByNameOrId("operators");
  op.fields.removeByName("role");
  app.save(op);
});
