// The lists people pick from, edited by admins under ECS Configuration. Kept in app_config "lists" as { key: [name, ...] }.
// Each list is also what the database accepts in its fields, together with values that are still in use after they were taken off.
//   fixed: names ECS itself looks for or fills in. They can be moved, not renamed or removed.
const LISTS = {
  role: { title: "Roles", about: "Who somebody is: on the operator, and per shift on an assignment. Net Control Operator gets the NCO alerts.", at: [["operators", "role"], ["assignments", "role"]], fixed: ["Net Control Operator"],
    items: ["Station Operator", "Net Control Operator", "Aide Station Captain", "Aide Station Volunteer", "Logistics", "Liaison", "Floater", "Backup"] },
  station_type: { title: "Position types", about: "Drafting a course from a map file uses the fixed ones. Messages from a Net Control position are acknowledged at once.", at: [["aide_stations", "type"]], fixed: ["Aide Station", "Net Control", "Start Line", "Finish Line"],
    items: ["Aide Station", "Net Control", "Command Post", "Staging", "Water Point", "Start Line", "Finish Line", "Other"] },
  station_status: { title: "Position status", about: "New ones from a map file are Standby. Closed ones cannot be picked for entries.", at: [["aide_stations", "status"]], fixed: ["Standby", "Closed"],
    items: ["Standby", "Active", "Closed", "Requested"] },
  license_class: { title: "License classes", about: "", at: [["operators", "license_class"]], fixed: [], items: ["General", "Technician", "Amateur Extra", "GMRS", "Other"] },
  operator_status: { title: "Operator status", about: "The dashboard counts Assigned. Off Duty can be hidden from the roster.", at: [["operators", "status"]], fixed: ["Assigned", "Off Duty"], items: ["Available", "Assigned", "En Route", "Off Duty", "Standby"] },
  request_type: { title: "Resource request types", about: "Timing asks for Medical when a bib needs help.", at: [["resource_requests", "type"]], fixed: ["Medical"],
    items: ["SAG", "Food", "Water", "Medical", "Logistics", "Personnel", "Equipment", "Information", "Other"] },
  message_type: { title: "Message types", about: "For radio traffic in the log.", at: [["event_logs", "message_type"]], fixed: ["General", "Resource Request"],
    items: ["General", "Net Check-in", "Situation Report", "Resource Request", "Medical", "Alert"] },
  frequency_use: { title: "Frequency use", about: "Primary Net is printed on paper forms.", at: [["frequencies", "use"]], fixed: ["Primary Net"], items: ["Primary Net", "Tactical", "Emergency", "Simplex", "Repeater", "Interop", "Other"] },
  frequency_mode: { title: "Frequency modes", about: "", at: [["frequencies", "mode"]], fixed: [], items: ["FM", "AM", "SSB", "DMR", "P25", "FRS", "GMRS", "Other"] },
};
const MAX = 40;

function stored(app) {
  try { return JSON.parse(app.findFirstRecordByFilter("app_config", "key = 'lists'").getString("value")) || {}; } catch (_) { return {}; }
}
const names = (app, key) => { const own = stored(app)[key]; return Array.isArray(own) && own.length ? own : LISTS[key].items; };

/** All lists for the browser: [{ key, title, about, fixed, items }]. An array, because the keys of an object go out in any order. */
function all() {
  const own = stored($app);
  return Object.keys(LISTS).map((k) => { const l = LISTS[k]; return { key: k, title: l.title, about: l.about, fixed: l.fixed, items: Array.isArray(own[k]) && own[k].length ? own[k] : l.items }; });
}

/** What a field gets when nobody filled it in: the first of its list. */
const first = (key) => names($app, key)[0];

/** POST /api/ecs/lists { key, items: [{ name, was }] } (admins). A name that changed is changed in every record that has it. */
function save(e) {
  const b = e.requestInfo().body || {}, key = String(b.key || "");
  if (!Object.prototype.hasOwnProperty.call(LISTS, key)) throw new BadRequestError("There is no such list.");
  const list = LISTS[key];
  const items = (Array.isArray(b.items) ? b.items : []).map((x) => ({ name: String((x && x.name) || "").trim(), was: String((x && x.was) || "") }));
  if (!items.length || items.length > MAX) throw new BadRequestError(`A list has 1 to ${MAX} names.`);
  if (items.some((x) => !x.name || x.name.length > 40 || /[\x00-\x1f<>]/.test(x.name))) throw new BadRequestError("Every name needs 1 to 40 characters, without < or >.");
  const low = items.map((x) => x.name.toLowerCase());
  if (low.some((x, i) => low.indexOf(x) !== i)) throw new BadRequestError("A name is in the list twice.");
  $app.runInTransaction((tx) => {
    const before = names(tx, key), now = items.map((x) => x.name);
    list.fixed.forEach((f) => { if (before.indexOf(f) >= 0 && now.indexOf(f) < 0) throw new BadRequestError(`"${f}" is used by ECS itself and has to stay.`); });
    const renamed = items.filter((x) => x.was && x.was !== x.name && before.indexOf(x.was) >= 0 && list.fixed.indexOf(x.was) < 0);
    list.at.forEach(([collection, field]) => {
      const accept = (values) => { const c = tx.findCollectionByNameOrId(collection); c.fields.getByName(field).values = values.filter((v, i) => v && values.indexOf(v) === i); tx.save(c); };
      if (renamed.length) {
        tx.db().newQuery("UPDATE backup_copies SET digest = ''").execute();          // also changed in copies (lib/backup.js): fetch those again
        accept([...tx.findCollectionByNameOrId(collection).fields.getByName(field).values, ...now]);
        // all at once, so that two names can trade places
        const bind = {};
        renamed.forEach((x, i) => { bind[`was${i}`] = x.was; bind[`now${i}`] = x.name; });
        tx.db().newQuery(`UPDATE ${collection} SET ${field} = CASE ${field} ${renamed.map((_, i) => `WHEN {:was${i}} THEN {:now${i}}`).join(" ")} ELSE ${field} END WHERE ${field} IN (${renamed.map((_, i) => `{:was${i}}`).join(", ")})`).bind(bind).execute();
      }
      const used = arrayOf(new DynamicModel({ v: "" }));
      tx.db().newQuery(`SELECT DISTINCT ${field} AS v FROM ${collection} WHERE ${field} != ''`).all(used);
      accept([...now, ...used.map((x) => x.v)]);
    });
    // the notification lists of the events name roles too (lib/alerts.js)
    if (key === "role" && renamed.length) tx.findRecordsByFilter("events", "id != ''", "", 0, 0).forEach((ev) => {
      let v = null;
      try { v = JSON.parse(ev.getString("notify") || "null"); } catch (_) { /* as not set */ }
      const lists = Object.values((v && v.lists) || {}).filter((l) => l.roles);
      if (!lists.length) return;
      lists.forEach((l) => {
        const next = {};
        Object.keys(l.roles).forEach((name) => { const x = renamed.filter((r) => r.was === name)[0]; next[x ? x.name : name] = l.roles[name]; });
        l.roles = next;
      });
      ev.set("notify", v);
      tx.save(ev);
    });
    const own = stored(tx);
    own[key] = now;
    let rec;
    try { rec = tx.findFirstRecordByFilter("app_config", "key = 'lists'"); } catch (_) { rec = new Record(tx.findCollectionByNameOrId("app_config")); rec.set("key", "lists"); }
    rec.set("value", JSON.stringify(own));
    tx.save(rec);
  });
  return e.json(200, { ok: true });
}

/** Put names on a list that it does not have yet (an event from another server uses them). */
function add(tx, key, more) {
  const now = names(tx, key), fresh = more.map((x) => x.trim()).filter((x, i, a) => x && x.length <= 40 && !/[\x00-\x1f<>]/.test(x) && a.indexOf(x) === i && now.indexOf(x) < 0);
  if (!fresh.length) return;
  LISTS[key].at.forEach(([collection, field]) => { const c = tx.findCollectionByNameOrId(collection), f = c.fields.getByName(field), has = [...f.values]; f.values = [...has, ...fresh.filter((x) => has.indexOf(x) < 0)]; tx.save(c); });
  const own = stored(tx);
  own[key] = [...now, ...fresh];
  let rec;
  try { rec = tx.findFirstRecordByFilter("app_config", "key = 'lists'"); } catch (_) { rec = new Record(tx.findCollectionByNameOrId("app_config")); rec.set("key", "lists"); }
  rec.set("value", JSON.stringify(own));
  tx.save(rec);
}

module.exports = { LISTS, add, all, first, save };
