/// <reference path="../pb_data/types.d.ts" />
//
//   events.notify   who is e-mailed and texted about what, and in which words (lib/alerts.js). Only admins change it
//   notify_queue    what is to be sent, and what became of it. No rules: only the server reads it. event_id is no relation,
//                   so that it is not part of the event's files and copies: another server must not send it again

migrate((app) => {
  const AT = "@request.body.module_access:isset = false", events = app.findCollectionByNameOrId("events");
  events.fields.add(new JSONField({ name: "notify", maxSize: 100000 }));
  if (events.updateRule.indexOf(AT) < 0) throw new Error("events: unexpected update rule");
  events.updateRule = events.updateRule.replace(AT, `${AT} && @request.body.notify:isset = false`);
  app.save(events);
  const text = (name, max) => ({ name, type: "text", max });
  app.save(new Collection({ type: "base", name: "notify_queue",
    indexes: ["CREATE UNIQUE INDEX idx_notify_queue_key ON notify_queue (key)", "CREATE INDEX idx_notify_queue ON notify_queue (status, event_id, at)"],
    fields: [{ ...text("key", 300), required: true }, text("event_id", 40), text("channel", 10), text("to", 300), text("name", 500), text("subject", 2000), text("body", 100000), text("status", 10), text("error", 500), text("at", 40), text("sent_at", 40)] }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("notify_queue"));
  const events = app.findCollectionByNameOrId("events");
  events.updateRule = events.updateRule.replace(" && @request.body.notify:isset = false", "");
  events.fields.removeByName("notify");
  app.save(events);
});
