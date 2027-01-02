/// <reference path="../pb_data/types.d.ts" />
//
// ECS server logic for PocketBase.
// NOTE: goja runs every handler in its own isolated JS VM, so handlers may not close over
// top-level variables — shared code is loaded with require() inside each handler.

// ---------------------------------------------------------------------- public routes
routerAdd("GET", "/api/ecs/health", (e) => {
  return e.json(200, { ok: true, app: "ecs", time: new Date().toISOString() });
});

// Event list for the login screens. Deliberately exposes NO pin and no briefing text.
routerAdd("GET", "/api/ecs/public-events", (e) => {
  // Lazily seed the admin PIN from ECS_ADMIN_PIN on a blank database. PocketBase JS hooks have
  // no "server started" event and migrations run after onBootstrap, so the first request does it.
  require(`${__hooks}/lib/auth.js`).seedAdminPin();
  const recs = $app.findRecordsByFilter("events", "", "-date", 1000, 0);
  return e.json(200, recs.map((r) => ({
    id: r.id,
    name: r.getString("name"),
    status: r.getString("status"),
    date: r.getString("date"),
    has_pin: !!r.getString("pin").trim(),
  })));
});

// names, logo and sidebar sections, needed before anybody signed in
routerAdd("GET", "/api/ecs/site", (e) => e.json(200, require(`${__hooks}/lib/branding.js`).site()));

routerAdd("POST", "/api/ecs/lists", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only.");
  return require(`${__hooks}/lib/lists.js`).save(e);
});

// who is told about radio messages and resource requests (lib/alerts.js). A problem here must never stop an entry.
onRecordCreate((e) => {
  e.next();
  try { require(`${__hooks}/lib/alerts.js`).consider(e.app, e.record); } catch (err) { console.log("[ecs] alerts:", String(err)); }
}, "event_logs", "resource_requests");
onRecordUpdate((e) => {
  const was = e.record.original(), changed = ["type", "priority", "message_type"].some((k) => e.record.getString(k) !== was.getString(k));
  e.next();
  if (changed) try { require(`${__hooks}/lib/alerts.js`).consider(e.app, e.record); } catch (err) { console.log("[ecs] alerts:", String(err)); }
}, "event_logs", "resource_requests");
cronAdd("ecs_alerts", "* * * * *", () => {
  try { require(`${__hooks}/lib/alerts.js`).send(); } catch (err) { console.log("[ecs] alerts cron:", String(err)); }
});
routerAdd("GET", "/api/ecs/alerts", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only.");
  return require(`${__hooks}/lib/alerts.js`).view(e);
});

// how e-mail and text messages are sent (lib/notify.js)
routerAdd("GET", "/api/ecs/notify", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only.");
  return e.json(200, require(`${__hooks}/lib/notify.js`).view());
});
routerAdd("POST", "/api/ecs/notify", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only.");
  return require(`${__hooks}/lib/notify.js`).save(e);
});
routerAdd("POST", "/api/ecs/notify/test", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Admins only.");
  return require(`${__hooks}/lib/notify.js`).test(e);
});

routerAdd("POST", "/api/ecs/login", (e) => require(`${__hooks}/lib/auth.js`).login(e));

// The app itself runs only its own script files. Reports and PocketBase's admin UI (/_/) are left alone.
routerUse((e) => {
  const p = e.request.url.path;
  if (p.indexOf("/api/") !== 0 && p.indexOf("/_") !== 0) {
    e.response.header().set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
    e.response.header().set("X-Content-Type-Options", "nosniff");
  }
  return e.next();
});

// ------------------------------------------------------------- server functions API
// /api/functions/<name>. The report URL shape is stable: printed/emailed report links rely on it.
const REQUIRE_AUTH = $apis.requireAuth("ecs_users");

routerAdd("POST", "/api/functions/sendICSEmail", (e) => require(`${__hooks}/lib/functions.js`).sendICSEmail(e), REQUIRE_AUTH);
routerAdd("POST", "/api/functions/aprsFiTracker", (e) => {
  const r = require(`${__hooks}/lib/functions.js`).aprsFiTracker();
  return e.json(r.status, r.body);
}, REQUIRE_AUTH);

// a whole event as a file, and back (lib/transfer.js)
routerAdd("GET", "/api/ecs/export", (e) => require(`${__hooks}/lib/transfer.js`).read(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/import/start", (e) => require(`${__hooks}/lib/transfer.js`).start(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/import/part", (e) => require(`${__hooks}/lib/transfer.js`).part(e), REQUIRE_AUTH, $apis.bodyLimit(64 * 1024 * 1024));
routerAdd("POST", "/api/ecs/import/finish", (e) => require(`${__hooks}/lib/transfer.js`).finish(e), REQUIRE_AUTH);

// a backup server that keeps a copy of events (lib/backup.js). The first four are for that server, with its key
routerAdd("GET", "/api/ecs/backup/events", (e) => require(`${__hooks}/lib/backup.js`).events(e));
routerAdd("GET", "/api/ecs/backup/event", (e) => require(`${__hooks}/lib/backup.js`).event(e));
routerAdd("GET", "/api/ecs/backup/file", (e) => require(`${__hooks}/lib/backup.js`).file(e));
routerAdd("POST", "/api/ecs/backup/done", (e) => require(`${__hooks}/lib/backup.js`).done(e), $apis.bodyLimit(256 * 1024));
routerAdd("POST", "/api/ecs/backup/putfile", (e) => require(`${__hooks}/lib/backup.js`).putFile(e), $apis.bodyLimit(100 * 1024 * 1024));
routerAdd("POST", "/api/ecs/backup/work", (e) => require(`${__hooks}/lib/backup.js`).work(e), $apis.bodyLimit(100 * 1024 * 1024));
routerAdd("POST", "/api/ecs/backup/took", (e) => require(`${__hooks}/lib/backup.js`).took(e));
routerAdd("POST", "/api/ecs/backup/back", (e) => require(`${__hooks}/lib/backup.js`).back(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/backup/step", (e) => require(`${__hooks}/lib/backup.js`).step(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/backup/status", (e) => require(`${__hooks}/lib/backup.js`).status(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/backup/net", (e) => require(`${__hooks}/lib/backup.js`).net(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/backup/servers", (e) => require(`${__hooks}/lib/backup.js`).servers(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/backup/local", (e) => require(`${__hooks}/lib/backup.js`).goLocal(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/backup/drop", (e) => require(`${__hooks}/lib/backup.js`).drop(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/backup/older", (e) => require(`${__hooks}/lib/backup.js`).olderOne(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/backup/key", (e) => require(`${__hooks}/lib/backup.js`).key(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/backup/source", (e) => require(`${__hooks}/lib/backup.js`).source(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/backup/run", (e) => require(`${__hooks}/lib/backup.js`).run(e), REQUIRE_AUTH);
cronAdd("ecs_backup", "* * * * *", () => {
  try { require(`${__hooks}/lib/backup.js`).tick(); } catch (err) { console.log("[ecs] backup:", String(err)); }
});
// Nobody changes an event that is a copy, whichever way they try. A copy comes in by SQL, past this. Deleting one is fine
onRecordCreate((e) => { require(`${__hooks}/lib/backup.js`).guard(e.app, e.record); e.next(); });
onRecordUpdate((e) => { require(`${__hooks}/lib/backup.js`).guard(e.app, e.record); e.next(); });
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/backup.js`).keepOn(e.record); e.next(); }, "events");
onRecordDelete((e) => { if (e.record.collection().name !== "events") require(`${__hooks}/lib/backup.js`).guard(e.app, e.record); e.next(); });
onRecordDeleteExecute((e) => { require(`${__hooks}/lib/backup.js`).forget(e.app, e.record.id); e.next(); }, "events");
onRecordAfterDeleteSuccess((e) => { require(`${__hooks}/lib/backup.js`).forgetOlder(e.record.id); e.next(); }, "events");

// Printable reports: plain GET links, so they open in a browser or a script without a login. The link carries
// the event's report key (?key=...), which signed-in users get from the route below. A session works too.
routerAdd("GET", "/api/ecs/report-key", (e) => require(`${__hooks}/lib/functions.js`).reportKey(e), REQUIRE_AUTH);
routerAdd("GET", "/api/functions/generatePrintableReport", (e) => require(`${__hooks}/lib/functions.js`).generatePrintableReport(e));

routerAdd("GET", "/api/ecs/everything", (e) => require(`${__hooks}/lib/functions.js`).everything(e), REQUIRE_AUTH);

// the AI connector (lib/mcp.js): the key is in the address
for (const m of ["GET", "POST", "DELETE"]) routerAdd(m, "/api/ecs/mcp/{key}", (e) => require(`${__hooks}/lib/mcp.js`).serve(e), $apis.bodyLimit(256 * 1024));
routerAdd("GET", "/api/ecs/ai-key", (e) => require(`${__hooks}/lib/mcp.js`).key(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/ai-key", (e) => require(`${__hooks}/lib/mcp.js`).key(e), REQUIRE_AUTH);
// an AI service looks here for a way to sign in. Without this it would get the start page of ECS, and give up on it
routerAdd("GET", "/.well-known/{path...}", (e) => e.json(404, { error: "Not found." }));

// APRS.fi position poller (every 5 minutes)
cronAdd("ecs_aprs_fi", "*/5 * * * *", () => {
  try { require(`${__hooks}/lib/functions.js`).aprsFiTracker(); } catch (err) { console.log("[ecs] aprs cron:", String(err)); }
});

// ---------------------------------------------------------------- orphaned links
// Deleting a station, frequency, operator, participant or log entry clears the links that pointed at
// it (and deletes a participant's status updates), in the same transaction as the delete.
// See lib/orphans.js. A nightly job repairs anything older.
onRecordDeleteExecute((e) => {
  require(`${__hooks}/lib/orphans.js`).onDelete(e.app, e.record);
  e.next();
}, "frequencies", "operators", "aide_stations", "participants", "event_logs");

// Admin-only report (GET) and repair (POST). Superusers and ECS admins only.
const ORPHAN_AUTH = $apis.requireAuth("ecs_users", "_superusers");
routerAdd("GET", "/api/ecs/admin/orphans", (e) => {
  const orphans = require(`${__hooks}/lib/orphans.js`);
  orphans.guard(e);
  const found = orphans.find($app);
  return e.json(200, { ok: true, total: found.reduce((n, f) => n + f.count, 0), orphans: found });
}, ORPHAN_AUTH);
routerAdd("POST", "/api/ecs/admin/orphans/clean", (e) => {
  const orphans = require(`${__hooks}/lib/orphans.js`);
  orphans.guard(e);
  const r = orphans.clean($app);
  return e.json(200, { ok: true, cleared: r.cleared, deleted: r.deleted });
}, ORPHAN_AUTH);

// Nightly repair of dead links. Set ECS_ORPHAN_CLEANUP=off in the env file to switch it off.
cronAdd("ecs_orphan_cleanup", "30 3 * * *", () => {
  if (String($os.getenv("ECS_ORPHAN_CLEANUP") || "").toLowerCase() === "off") return;
  try {
    const r = require(`${__hooks}/lib/orphans.js`).clean($app);
    if (r.cleared || r.deleted) console.log(`[ecs] orphan cleanup: cleared ${r.cleared} link(s), deleted ${r.deleted} record(s)`);
  } catch (err) { console.log("[ecs] orphan cleanup:", String(err)); }
});

// ------------------------------------------------------- record defaults + audit fields
// (schema defaults and created_date/updated_date/created_by)
const ECS_COLLECTIONS = [
  "events", "aide_stations", "frequencies", "operators", "assignments", "event_logs",
  "resource_requests", "participants", "participant_status_updates", "event_documents",
  "bulletins", "app_config", "event_overlays", "races", "race_stops", "nco_tasks",
];

// Browser requests can never forge audit fields.
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    const now = new Date().toISOString();
    e.record.set("created_date", now);
    e.record.set("updated_date", now);
    e.record.set("created_by", (e.auth && e.auth.getString("label")) || "");
  }
  e.next();
}, ...ECS_COLLECTIONS);

onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    const orig = e.record.original();
    e.record.set("created_date", orig.get("created_date"));
    e.record.set("created_by", orig.get("created_by"));
  }
  e.next();
}, ...ECS_COLLECTIONS);

onRecordCreate((e) => {
  const D = {
    events: { status: "Planning", timezone: "America/Phoenix" },
    aide_stations: { type: "=station_type", status: "=station_status", sort_order: 0, position_source: "None" },
    frequencies: { mode: "=frequency_mode", use: "=frequency_use", sort_order: 0 },
    operators: { status: "=operator_status", position_source: "None" },
    assignments: { role: "=role", status: "Scheduled" },
    event_logs: { type: "communication", priority: "Routine", message_type: "General" },
    resource_requests: { type: "=request_type", status: "Pending", priority: "Routine" },
    participants: { status: "Active" },
    participant_status_updates: { update_type: "Seen" },
    bulletins: { priority: "Routine" },
  }[e.record.collection().name] || {};
  Object.keys(D).forEach((k) => {
    const v = e.record.get(k);
    if (v === "" || v === null || v === undefined) e.record.set(k, String(D[k])[0] === "=" ? require(`${__hooks}/lib/lists.js`).first(D[k].slice(1)) : D[k]);      // "=": first of that list
  });
  const now = new Date().toISOString();
  if (!e.record.getString("created_date")) e.record.set("created_date", now);
  if (!e.record.getString("updated_date")) e.record.set("updated_date", now);
  e.next();
}, ...ECS_COLLECTIONS);

onRecordUpdate((e) => {
  // importer (superuser) may pin an explicit updated_date; everything else gets "now"
  e.record.set("updated_date", new Date().toISOString());
  e.next();
}, ...ECS_COLLECTIONS);

// Map overlays (GPX/KML converted to GeoJSON by the browser): refuse anything the map could not draw.
onRecordCreateRequest((e) => { require(`${__hooks}/lib/overlays_check.js`).check(e.record); e.next(); }, "event_overlays");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/overlays_check.js`).check(e.record); e.next(); }, "event_overlays");

// ------------------------------------------------------------- races and courses
routerAdd("POST", "/api/ecs/course", (e) => require(`${__hooks}/lib/races.js`).saveCourse(e), REQUIRE_AUTH);
onRecordCreateRequest((e) => { require(`${__hooks}/lib/races.js`).checkParticipant(e.record); e.next(); }, "participants");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/races.js`).checkParticipant(e.record); e.next(); }, "participants");

// ------------------------------------------------------------- participant tracking (lib/tracking.js)
// People enter sightings; the server works out visit, location and status from them.
routerAdd("POST", "/api/ecs/sighting", (e) => require(`${__hooks}/lib/tracking.js`).sighting(e), REQUIRE_AUTH);
// what may have waited on a device that was offline (lib/entries.js)
routerAdd("POST", "/api/ecs/entry", (e) => require(`${__hooks}/lib/entries.js`).entry(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/take-back", (e) => require(`${__hooks}/lib/entries.js`).takeBack(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/reconcile", (e) => require(`${__hooks}/lib/entries.js`).reconcile(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/reviews", (e) => require(`${__hooks}/lib/review.js`).list(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/review", (e) => require(`${__hooks}/lib/review.js`).decide(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/relay-form", (e) => require(`${__hooks}/lib/entries.js`).relayForm(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/station-update", (e) => require(`${__hooks}/lib/updates.js`).create(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/relay-prefix", (e) => require(`${__hooks}/lib/entries.js`).relayPrefix(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/station-here", (e) => require(`${__hooks}/lib/links.js`).here(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/station-links", (e) => require(`${__hooks}/lib/links.js`).list(e), REQUIRE_AUTH);
// assignments refer to people and positions by name
onRecordUpdateRequest((e) => require(`${__hooks}/lib/datatable.js`).renamed(e), "operators", "aide_stations");
routerAdd("POST", "/api/ecs/data-table", (e) => require(`${__hooks}/lib/datatable.js`).save(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/event-stats", (e) => require(`${__hooks}/lib/stats.js`).eventStats(e), REQUIRE_AUTH);
routerAdd("GET", "/api/ecs/station-reports", (e) => require(`${__hooks}/lib/entries.js`).stationReports(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/check", (e) => require(`${__hooks}/lib/tracking.js`).check(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/accept-sighting", (e) => require(`${__hooks}/lib/tracking.js`).acceptSighting(e), REQUIRE_AUTH);
routerAdd("POST", "/api/ecs/merge-bib", (e) => require(`${__hooks}/lib/tracking.js`).mergeBib(e), REQUIRE_AUTH);
onRecordCreate((e) => { require(`${__hooks}/lib/tracking.js`).checkBib(e.app, e.record); e.next(); }, "participants");
onRecordUpdate((e) => { require(`${__hooks}/lib/tracking.js`).checkBib(e.app, e.record); e.next(); }, "participants");
onRecordUpdateExecute((e) => {
  const moved = e.record.original().getString("race_id") !== e.record.getString("race_id");
  e.next();
  if (moved) require(`${__hooks}/lib/tracking.js`).recompute(e.app, e.record.id);
}, "participants");
onRecordCreateExecute((e) => { e.next(); require(`${__hooks}/lib/tracking.js`).sightingSaved(e.app, e.record, null); }, "participant_status_updates");
onRecordUpdateExecute((e) => {
  const before = e.record.original();
  e.next();
  require(`${__hooks}/lib/tracking.js`).sightingSaved(e.app, e.record, before);
}, "participant_status_updates");
onRecordDeleteExecute((e) => {
  const who = e.record.getString("participant_id"), type = e.record.getString("update_type");
  e.next();
  require(`${__hooks}/lib/tracking.js`).recompute(e.app, who, type);
}, "participant_status_updates");
onRecordUpdateExecute((e) => {
  const b = e.record.original(), changed = ["start_time", "baseline_mph", "fast_mph"].some((f) => b.getString(f) !== e.record.getString(f));
  e.next();
  if (changed) require(`${__hooks}/lib/tracking.js`).recomputeRace(e.app, e.record.id);
}, "races");

onRecordUpdateExecute((e) => {
  const before = e.record.original().getString("tracking") === "InOut";
  e.next();
  if (before !== (e.record.getString("tracking") === "InOut")) require(`${__hooks}/lib/tracking.js`).recomputeEvent(e.app, e.record.id);
}, "events");

// ------------------------------------------------------------- what was changed afterwards (lib/changes.js)
const KEPT = ["event_logs", "participant_status_updates", "resource_requests"];
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/changes.js`).seen(e); e.next(); }, "resource_requests");
onRecordUpdateRequest((e) => require(`${__hooks}/lib/changes.js`).keep(e, "update"), ...KEPT);
onRecordDeleteRequest((e) => require(`${__hooks}/lib/changes.js`).keep(e, "delete"), ...KEPT);
onRecordCreateRequest((e) => require(`${__hooks}/lib/changes.js`).logRequest(e), "resource_requests");
onRecordUpdateRequest((e) => require(`${__hooks}/lib/changes.js`).checkText(e), "events");

// ------------------------------------------------------------- integration settings (app_config)
// aprs_api_key and map_tiles are written by admins from the app. Check what they send.
onRecordCreateRequest((e) => { require(`${__hooks}/lib/settings.js`).check(e.record); e.next(); }, "app_config");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/settings.js`).check(e.record); e.next(); }, "app_config");

// The aprs.fi key is write-only from the browser: responses carry only a hint (its last 4 characters).
// Superuser requests (/_/ admin UI) see the real value.
onRecordEnrich((e) => {
  if (e.requestInfo && e.requestInfo.hasSuperuserAuth()) return e.next();
  if (e.record.getString("key") === "aprs_api_key") {
    const v = e.record.getString("value");
    e.record.withCustomData(true);
    e.record.set("value_hint", v ? v.slice(-4) : "");
    e.record.set("value", "");
  }
  e.next();
}, "app_config");

// ----------------------------------------------------------------------- secrets hygiene
// Event PINs and other events' briefing text are only visible to admins / their own event.
onRecordEnrich((e) => {
  const auth = e.requestInfo && e.requestInfo.auth;
  const isSuper = e.requestInfo && e.requestInfo.hasSuperuserAuth();
  e.record.withCustomData(true);
  e.record.set("has_pin", !!e.record.getString("pin").trim());
  const copy = require(`${__hooks}/lib/backup.js`).copyOf($app, e.record.id);
  if (copy) e.record.set("copy", copy);
  const merged = require(`${__hooks}/lib/backup.js`).mergedAt(e.record.id);
  if (merged) e.record.set("merged", merged);
  if (isSuper) return e.next();
  const isAdmin = auth && auth.collection().name === "ecs_users" && auth.getString("role") === "admin";
  if (isAdmin) { e.record.unhide("pin"); return e.next(); }
  e.record.hide("pin");
  const own = auth && auth.getString("event_id") === e.record.id;
  if (!own) e.record.hide("discussion", "conops_comms", "notes", "documents_url");
  e.next();
}, "events");

// App admins set the PIN with `new_pin` (see takePin).
onRecordCreateRequest((e) => { require(`${__hooks}/lib/auth.js`).takePin(e); e.next(); }, "events");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/auth.js`).takePin(e); e.next(); }, "events");

// Every event has a report key. A changed PIN also replaces the key, and that of the AI connector, so old links stop working.
onRecordCreate((e) => {
  if (!e.record.getString("report_key")) e.record.set("report_key", $security.randomString(32));
  e.next();
}, "events");
onRecordUpdate((e) => {
  if (!e.record.getString("report_key") || e.record.original().getString("pin") !== e.record.getString("pin")) {
    e.record.set("report_key", $security.randomString(32));
    if (e.record.original().getString("pin") !== e.record.getString("pin") && e.record.getString("ai_key")) e.record.set("ai_key", $security.randomString(40));
  }
  e.next();
}, "events");

// A changed PIN signs everybody out of that scope.
onRecordAfterUpdateSuccess((e) => {
  const auth = require(`${__hooks}/lib/auth.js`);
  if (e.record.collection().name === "events") {
    if (e.record.original().getString("pin") !== e.record.getString("pin")) auth.revokeSessions("event", e.record.id);
  } else if (e.record.getString("key") === "admin_pin") {
    auth.revokeSessions("admin", "");
  }
  e.next();
}, "events", "app_config");
