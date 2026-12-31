/// <reference path="../pb_data/types.d.ts" />
//
//   arrivals   every entry as it arrived, one row per line, kept when net control corrects or deletes the record it became. So a second
//              copy (read over the radio and sent by the phone, or sent twice) is recognized, whatever happened to the first one.
//              client_id: the sender's id; via: "radio" (Bulk Entry), "phone" (waited on a device) or ""; key: what must be equal for two
//              copies; data: what was entered; record_id: the record it became; joined: the client_id of the other copy;
//              last: nothing else from this sheet is waiting on the phone
//   reviews    where the copies do not agree and a person decides. mine is net control's, theirs is the station's

migrate((app) => {
  const events = app.findCollectionByNameOrId("events").id;
  const OWN = '@request.auth.id != "" && (@request.auth.role = "admin" || event_id = @request.auth.event_id)';
  const text = (name, max) => ({ name, type: "text", max });
  const event = () => ({ name: "event_id", type: "relation", collectionId: events, cascadeDelete: true, maxSelect: 1, required: true });
  app.save(new Collection({
    type: "base", name: "arrivals",                  // no rules: only the server reads and writes it
    fields: [event(), text("kind", 10), text("client_id", 64), text("via", 10), text("sheet", 20), text("form", 10), text("key", 300), text("at", 40),
      { name: "data", type: "json", maxSize: 60000 }, text("record_id", 40), text("joined", 64), { name: "last", type: "bool" }],
    indexes: [
      "CREATE UNIQUE INDEX idx_arrivals_client ON arrivals (event_id, client_id)",
      "CREATE INDEX idx_arrivals_key ON arrivals (event_id, key)",
      "CREATE INDEX idx_arrivals_record ON arrivals (record_id)",
      "CREATE INDEX idx_arrivals_sheet ON arrivals (event_id, sheet) WHERE sheet != ''",
    ],
  }));
  app.save(new Collection({
    type: "base", name: "reviews", listRule: OWN, viewRule: OWN,             // written by the server only
    fields: [event(), text("kind", 10), text("reason", 20), text("arrival_id", 40), text("record_id", 40), text("station_name", 255), text("sheet", 20), text("form", 10),
      { name: "mine", type: "json", maxSize: 60000 }, { name: "theirs", type: "json", maxSize: 60000 }, text("at", 40),
      text("decision", 10), text("decided_by", 255), text("decided_at", 40)],
    indexes: ["CREATE INDEX idx_reviews_event ON reviews (event_id, decision)"],
  }));
  // what is here already, as it is now: nothing older was kept
  const id = "'m' || substr(lower(hex(randomblob(8))), 1, 14)";
  app.db().newQuery(`INSERT OR IGNORE INTO arrivals (id, event_id, kind, client_id, via, sheet, form, key, at, data, record_id, joined, last)
    SELECT ${id}, event_id, CASE update_type WHEN 'Check' THEN 'check' ELSE 'bib' END, client_id, CASE via WHEN 'radio' THEN 'radio' WHEN 'both' THEN 'phone' ELSE '' END, '', form_code,
      update_type || '|' || aide_station_id || '|' || upper(trim(bib_number)), timestamp,
      json_object('bib', bib_number, 'type', update_type, 'station', aide_station_id, 'station_name', aide_station_name, 'at', timestamp, 'comment', comment, 'by', recorded_by),
      id, CASE WHEN via = 'both' OR (via != 'radio' AND form_code != '') THEN 'before' ELSE '' END, FALSE
    FROM participant_status_updates WHERE client_id != ''`).execute();
  app.db().newQuery(`INSERT OR IGNORE INTO arrivals (id, event_id, kind, client_id, via, sheet, form, key, at, data, record_id, joined, last)
    SELECT ${id}, event_id, 'request', id, via, relay_code, form_code, type, made_at,
      json_object('type', type, 'item', item, 'priority', priority, 'notes', notes, 'station_name', station_name, 'requested_by', requested_by, 'at', made_at),
      id, CASE WHEN phone_id != '' OR (via != 'radio' AND form_code != '') THEN 'before' ELSE '' END, FALSE
    FROM resource_requests WHERE via != ''`).execute();
}, (app) => {
  app.delete(app.findCollectionByNameOrId("reviews"));
  app.delete(app.findCollectionByNameOrId("arrivals"));
});
