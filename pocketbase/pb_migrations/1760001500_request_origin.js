/// <reference path="../pb_data/types.d.ts" />
//
// resource_requests, for requests that reach net control later than they were made (by radio, or from a phone that was offline)
//   made_at      when the request was made, if that is not when it was entered
//   relay_code   the short code on the volunteer's screen, read out on the radio, so the two copies can be matched

migrate((app) => {
  const c = app.findCollectionByNameOrId("resource_requests");
  c.fields.add(new TextField({ name: "made_at", max: 40 }));
  c.fields.add(new TextField({ name: "relay_code", max: 10 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("resource_requests");
  ["made_at", "relay_code"].forEach((f) => c.fields.removeByName(f));
  app.save(c);
});
