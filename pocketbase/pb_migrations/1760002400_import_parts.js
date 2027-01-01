/// <reference path="../pb_data/types.d.ts" />
//
//   import_parts   an event file on its way in (lib/transfer.js): the browser sends it in pieces, and nothing of it counts until all are
//                  there. No rules, so only the server reads it. What is left of an import that was broken off goes after a day.

migrate((app) => {
  const c = new Collection({ type: "base", name: "import_parts", fields: [
    { name: "import_id", type: "text", required: true, max: 40 }, { name: "n", type: "number" },
    { name: "data", type: "text", max: 40000000 }, { name: "at", type: "text", max: 40 },
  ], indexes: ["CREATE UNIQUE INDEX idx_import_parts ON import_parts (import_id, n)"] });
  app.save(c);
}, (app) => app.delete(app.findCollectionByNameOrId("import_parts")));
