/// <reference path="../pb_data/types.d.ts" />
//
// For what reaches the server later than it happened (lib/entries.js).
//   event_logs                   created_date is when it happened; received_at when the server got it, if that was later.
//                                batch, batch_at: the entry that counts what a station sent after it was offline
//   resource_requests            via: "phone" | "radio"; phone_id: the phone's copy that was joined into this one;
//                                duplicate_of: may be the same as that request, until a person says so or not
//   participant_status_updates   via: "radio" when net control typed it in for a station (Bulk Entry)
//   events                       offline_paper_min, offline_radio_min: when a phone that is offline warns (0: 15 and 60)
//                                nco_needs_ack: messages that net control sends need an ACK too. Off: they are acknowledged at once
//                                acknowledged, acknowledged_by: seen by net control, as for messages
//   relay_forms                  one per list that was read over the radio and saved on Bulk Entry. code: the confirmation code that net
//                                control reads back; sheet: the code on the phone's sheet ("CB-A7"), if there was one
//   form_code                    on what was on such a list: the confirmation code. relay_code on a request: the sheet code
//   relay_phones                 the prefix of the sheet codes on each phone ("CB-A" at Casa Blanca), unique in the event

migrate((app) => {
  const edit = (name, fn) => { const c = app.findCollectionByNameOrId(name); fn(c); app.save(c); };
  edit("event_logs", (c) => {
    c.fields.add(new TextField({ name: "received_at", max: 40 }));
    c.fields.add(new TextField({ name: "batch_at", max: 40 }));
    c.fields.add(new JSONField({ name: "batch", maxSize: 5000 }));
    c.fields.add(new TextField({ name: "form_code", max: 10 }));
  });
  edit("resource_requests", (c) => {
    c.fields.add(new TextField({ name: "via", max: 10 }));
    c.fields.add(new TextField({ name: "phone_id", max: 500 }));
    c.fields.add(new TextField({ name: "device", max: 64, hidden: true }));
    c.fields.add(new TextField({ name: "duplicate_of", max: 40 }));
    c.fields.add(new BoolField({ name: "acknowledged" }));
    c.fields.add(new TextField({ name: "acknowledged_by", max: 255 }));
    c.fields.add(new TextField({ name: "form_code", max: 10 }));
    c.fields.getByName("relay_code").max = 20;
  });
  app.db().newQuery("UPDATE resource_requests SET acknowledged = TRUE WHERE status != 'Pending'").execute();
  edit("participant_status_updates", (c) => { c.fields.add(new TextField({ name: "via", max: 10 })); c.fields.add(new TextField({ name: "form_code", max: 10 })); });
  edit("events", (c) => {
    c.fields.add(new NumberField({ name: "offline_paper_min", min: 0, max: 1440, onlyInt: true }));
    c.fields.add(new NumberField({ name: "offline_radio_min", min: 0, max: 1440, onlyInt: true }));
    c.fields.add(new BoolField({ name: "nco_needs_ack" }));
  });
  app.save(new Collection({
    type: "base", name: "relay_phones",           // no rules: only the server reads and writes it
    fields: [
      { name: "event_id", type: "relation", collectionId: app.findCollectionByNameOrId("events").id, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "station_id", type: "relation", collectionId: app.findCollectionByNameOrId("aide_stations").id, cascadeDelete: false, maxSelect: 1 },
      { name: "device", type: "text", max: 64, required: true },
      { name: "prefix", type: "text", max: 12, required: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_relay_phones_prefix ON relay_phones (event_id, prefix)"],
  }));
  const OWN = '@request.auth.id != "" && (@request.auth.role = "admin" || event_id = @request.auth.event_id)';
  app.save(new Collection({
    type: "base", name: "relay_forms", listRule: OWN, viewRule: OWN,           // written by the server only
    fields: [
      { name: "event_id", type: "relation", collectionId: app.findCollectionByNameOrId("events").id, cascadeDelete: true, maxSelect: 1, required: true },
      { name: "code", type: "text", max: 10, required: true },
      { name: "sheet", type: "text", max: 20 },
      { name: "client_id", type: "text", max: 64, hidden: true },
      { name: "station_name", type: "text", max: 255 },
      { name: "read_by", type: "text", max: 40 },
      { name: "entered_by", type: "text", max: 255 },
      { name: "at", type: "text", max: 40 },
      { name: "summary", type: "text", max: 300 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_relay_forms_code ON relay_forms (event_id, code)"],
  }));
}, (app) => {
  const drop = (name, fields) => { const c = app.findCollectionByNameOrId(name); fields.forEach((f) => c.fields.removeByName(f)); app.save(c); };
  app.delete(app.findCollectionByNameOrId("relay_forms"));
  app.delete(app.findCollectionByNameOrId("relay_phones"));
  drop("events", ["offline_paper_min", "offline_radio_min", "nco_needs_ack"]);
  drop("participant_status_updates", ["via", "form_code"]);
  drop("resource_requests", ["via", "device", "phone_id", "duplicate_of", "form_code", "acknowledged", "acknowledged_by"]);
  drop("event_logs", ["received_at", "batch_at", "batch", "form_code"]);
});
