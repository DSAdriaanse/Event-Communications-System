/// <reference path="../pb_data/types.d.ts" />
//
// NCO tasks: one record per event and task, due at fixed times on the event's clock.
//   every_min + offset_min   every so many minutes, counted from offset_min past midnight (120 + 15: 00:15, 02:15, 04:15, ...)
//   times                    or at these times of the day ("06:00,18:00"); then every_min is 0
//   since                    slots before this do not count (when the task was added or its times were changed)
//   done_slot                the last slot that was taken care of; done_at, done_by: when and by whom
// Before, the list and the timers were two app_config values shared by all events (nco_tasks, nco_timers). A list that was
// changed there is copied to every event that is not completed. The old values stay, but nothing reads them anymore.

migrate((app) => {
  const AUTH = '@request.auth.id != ""', ADMIN = '@request.auth.role = "admin"';
  const OWN = `${AUTH} && (${ADMIN} || event_id = @request.auth.event_id)`;
  const TIMES = "([01][0-9]|2[0-3]):[0-5][0-9]";
  app.save(new Collection({
    type: "base", name: "nco_tasks",
    listRule: OWN, viewRule: OWN, createRule: OWN, deleteRule: OWN,
    updateRule: `${OWN} && (@request.body.event_id:isset = false || @request.body.event_id = event_id)`,
    fields: [
      { name: "id", type: "text", system: true, primaryKey: true, required: true, min: 15, max: 24, pattern: "^[a-z0-9]+$", autogeneratePattern: "[a-z0-9]{15}" },
      { name: "event_id", type: "relation", collectionId: app.findCollectionByNameOrId("events").id, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "label", type: "text", max: 200, required: true },
      { name: "description", type: "text", max: 1000 },
      { name: "every_min", type: "number", min: 0, max: 1440, onlyInt: true },
      { name: "offset_min", type: "number", min: 0, max: 1439, onlyInt: true },
      { name: "times", type: "text", max: 300, pattern: `^${TIMES}(,${TIMES})*$` },
      { name: "since", type: "text", max: 40 },
      { name: "done_slot", type: "text", max: 40 },
      { name: "done_at", type: "text", max: 40 },
      { name: "done_by", type: "text", max: 40 },
      { name: "created_date", type: "date" }, { name: "updated_date", type: "date" }, { name: "created_by", type: "text", max: 255 },
    ],
    indexes: ["CREATE INDEX idx_nco_tasks_event ON nco_tasks (event_id)"],
  }));

  const cfg = app.findCollectionByNameOrId("app_config");
  cfg.createRule = `${AUTH} && ${ADMIN}`;
  cfg.updateRule = `${AUTH} && ${ADMIN}`;
  app.save(cfg);

  let list = [];
  try { list = JSON.parse(app.findFirstRecordByFilter("app_config", "key = 'nco_tasks'").getString("value")); } catch (_) { /* never changed */ }
  if (!Array.isArray(list) || !list.length) return;
  const STEPS = [10, 15, 20, 30, 60, 120, 180, 240, 360, 480, 720, 1440], now = new Date().toISOString();
  const col = app.findCollectionByNameOrId("nco_tasks");
  app.findRecordsByFilter("events", "status != 'Completed'", "", 0, 0).forEach((ev) => {
    list.forEach((t) => {
      if (!t || !t.label) return;
      const min = (Number(t.interval) || 1800) / 60;
      const r = new Record(col);
      r.set("event_id", ev.id); r.set("label", String(t.label).slice(0, 200)); r.set("description", String(t.desc || "").slice(0, 1000));
      r.set("every_min", STEPS.reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a))); r.set("since", now); r.set("created_date", now); r.set("updated_date", now);
      app.save(r);
    });
  });
}, (app) => {
  const AUTH = '@request.auth.id != ""', ADMIN = '@request.auth.role = "admin"';
  const cfg = app.findCollectionByNameOrId("app_config");
  cfg.createRule = `${AUTH} && (${ADMIN} || @request.body.key = "nco_timers" || @request.body.key = "nco_tasks")`;
  cfg.updateRule = `${AUTH} && (${ADMIN} || key = "nco_timers" || key = "nco_tasks")`;
  app.save(cfg);
  app.delete(app.findCollectionByNameOrId("nco_tasks"));
});
