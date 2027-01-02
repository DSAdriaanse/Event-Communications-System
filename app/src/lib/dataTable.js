// The tables of the Event Data Editor: what is in each column, how a cell is read and written, and what came from a spreadsheet. Pure.
import { ASSIGNMENT_STATUSES, POSITION_SOURCES } from "./choices.js";
import { fromEventLocalInput, toEventLocalInput } from "./eventTime.js";

const MODE_WORDS = { nco: "Net Control", operator: "Station Operator", crew: "Station Crew" };
/** kind: text | upper | number | list (of ECS Configuration) | choice (fixed) | words (several, with commas) | time | operator | station | frequency | waypoint. also: other headings that a spreadsheet may have */
const PLACE = (sources) => [
  { f: "position_source", label: "Position source", kind: "choice", options: sources, w: 130, also: ["source"] },
  ...(sources.includes("Waypoint") ? [{ f: "waypoint_name", label: "Waypoint", kind: "waypoint", w: 150 }] : []),
  { f: "tracking_identifier", label: "APRS callsign", kind: "text", max: 255, w: 130, also: ["aprs", "tracking identifier", "tracker"] },
  { f: "latitude", label: "Latitude", kind: "number", min: -90, max: 90, w: 110, also: ["lat"] },
  { f: "longitude", label: "Longitude", kind: "number", min: -180, max: 180, w: 110, also: ["lon", "lng", "long"] },
];
const NOTES = { f: "notes", label: "Notes", kind: "text", max: 200000, w: 240, also: ["note", "comment", "comments"] };
export const TABLES = [
  { key: "operators", entity: "operators", page: "Operators", label: "Personnel", one: "operator", id: "callsign", unique: ["callsign"], columns: [
    { f: "callsign", label: "Callsign", kind: "upper", must: true, max: 255, w: 120, also: ["call", "call sign"] },
    { f: "full_name", label: "Full name", kind: "text", must: true, max: 5000, w: 180, also: ["name", "operator"] },
    { f: "phone", label: "Phone", kind: "text", max: 100, w: 130, also: ["phone number", "cell", "mobile"] },
    { f: "email", label: "E-mail", kind: "text", max: 255, w: 190, also: ["email", "e mail", "email address"] },
    { f: "license_class", label: "License", kind: "list", list: "license_class", w: 140, also: ["license class", "class"] },
    { f: "role", label: "Role", kind: "list", list: "role", w: 180 },
    { f: "status", label: "Status", kind: "list", list: "operator_status", w: 120 },
    { f: "default_mode", label: "Mode at sign-in", kind: "choice", options: Object.keys(MODE_WORDS), words: MODE_WORDS, w: 150, also: ["mode"] },
    { f: "certifications", label: "Certifications", kind: "words", w: 180, also: ["certs"] },
    ...PLACE(POSITION_SOURCES), NOTES] },
  { key: "assignments", entity: "assignments", page: "Assignments", label: "Assignments", one: "assignment", id: "operator_callsign", unique: [], columns: [
    { f: "operator_callsign", label: "Operator", kind: "operator", must: true, w: 150, also: ["callsign", "call", "operator callsign"] },
    { f: "station_name", label: "Station", kind: "station", must: true, w: 190, also: ["position", "station name", "location"] },
    { f: "role", label: "Role", kind: "list", list: "role", w: 180 },
    { f: "start_time", label: "Start", kind: "time", w: 160, also: ["start time", "from", "on"] },
    { f: "end_time", label: "End", kind: "time", w: 160, also: ["end time", "until", "to", "off"] },
    { f: "status", label: "Status", kind: "choice", options: ASSIGNMENT_STATUSES, w: 130 }, NOTES] },
  { key: "frequencies", entity: "frequencies", page: "Frequencies", label: "Frequencies", one: "frequency", id: "name", unique: ["name"], columns: [
    { f: "name", label: "Name", kind: "text", must: true, max: 5000, w: 180, also: ["channel", "channel name"] },
    { f: "frequency_mhz", label: "MHz", kind: "number", min: 0, max: 300000, w: 110, also: ["frequency", "freq", "frequency mhz", "rx", "output"] },
    { f: "repeater_offset", label: "Offset", kind: "text", max: 100, w: 100, also: ["repeater offset", "shift"] },
    { f: "tone", label: "Tone", kind: "text", max: 100, w: 100, also: ["pl", "ctcss", "pl tone"] },
    { f: "mode", label: "Mode", kind: "list", list: "frequency_mode", w: 110 },
    { f: "use", label: "Use", kind: "list", list: "frequency_use", w: 140, also: ["function"] },
    { f: "remarks", label: "Remarks", kind: "text", max: 200000, w: 220 }, NOTES] },
  { key: "aide_stations", entity: "aideStations", page: "AideStations", label: "Positions", one: "position", id: "station_id", unique: ["station_id", "name"], columns: [
    { f: "station_id", label: "ID", kind: "text", max: 100, w: 90, also: ["position id", "station id", "code"] },
    { f: "name", label: "Name", kind: "text", must: true, max: 5000, w: 190, also: ["position", "position name", "station", "station name"] },
    { f: "type", label: "Type", kind: "list", list: "station_type", w: 150 },
    { f: "status", label: "Status", kind: "list", list: "station_status", w: 120 },
    { f: "primary_frequency_id", label: "Primary frequency", kind: "frequency", w: 170, also: ["frequency", "primary"] },
    { f: "backup_frequency_id", label: "Backup frequency", kind: "frequency", w: 170, also: ["backup"] },
    { f: "start_datetime", label: "Opens", kind: "time", w: 160, also: ["start", "open", "start date/time"] },
    { f: "end_datetime", label: "Closes", kind: "time", w: 160, also: ["end", "close", "end date/time"] },
    { f: "assets", label: "Assets", kind: "words", w: 180, also: ["equipment"] },
    ...PLACE([...POSITION_SOURCES, "Waypoint"]), NOTES] },
];
export const tableOf = (key) => TABLES.find((t) => t.key === key);

const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const norm = (s) => String(s || "").toLowerCase().replace(/[*_\-.]+/g, " ").replace(/\s+/g, " ").trim();

/** What a cell shows for the value in a record. ctx: { tz, lists: { key: [names] }, operators, stations, frequencies, waypoints: [{ name, lat, lng }] } */
export function toText(c, v, ctx) {
  if (v === null || v === undefined || v === "") return "";
  if (c.kind === "words") return (Array.isArray(v) ? v : [v]).join(", ");
  if (c.kind === "time") return toEventLocalInput(v, ctx.tz).replace("T", " ");
  if (c.kind === "frequency") return ctx.frequencies.find((x) => x.id === v)?.name || "";
  if (c.kind === "choice" && c.words) return c.words[v] || v;
  if (c.kind === "number") return v === 0 ? "" : String(v);          // the database keeps 0 for nothing
  return String(v);
}

/** "2027-04-03 18:30", "4/3/2027 6:30 PM", "4/3/27 18:30" -> "2027-04-03T18:30", or null. Month first. */
export function readTime(text) {
  const s = text.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](.+)$/.exec(s), y, mo, d, t;
  if (m) [, y, mo, d, t] = m;
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4}) (.+)$/.exec(s))) { [, mo, d, y, t] = m; if (y.length === 2) y = `20${y}`; } else return null;
  const c = /^(\d{1,2}):?(\d{2})(?::\d{2}(?:\.\d+)?)? ?([ap])?\.?(?:m\.?)?$/i.exec(t.trim());
  if (!c) return null;
  let h = Number(c[1]);
  const p = (c[3] || "").toLowerCase();
  if (p && (h < 1 || h > 12)) return null;
  if (p) h = (h % 12) + (p === "p" ? 12 : 0);
  const at = new Date(Date.UTC(Number(y), mo - 1, Number(d), h, Number(c[2])));
  if (h > 23 || Number(c[2]) > 59 || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== Number(d)) return null;
  return at.toISOString().slice(0, 16);
}

/** What somebody typed or pasted -> { value, text: as it is written from now on } or { error }. */
export function fromText(c, raw, ctx) {
  const t = String(raw ?? "").trim(), empty = c.kind === "words" ? [] : c.kind === "number" ? null : "";
  if (!t) return c.must ? { error: `${c.label} is needed` } : { value: empty, text: "" };
  const pick = (list, what) => { const hit = list.find((x) => same(x, t)); return hit !== undefined ? { value: hit, text: hit } : { error: `"${t}" is not ${what}` }; };
  switch (c.kind) {
    case "number": {
      const n = Number(t.replace(/^\+/, "").replace(/ ?mhz$/i, ""));
      return !isFinite(n) ? { error: `"${t}" is not a number` } : n < c.min || n > c.max ? { error: `${c.label} goes from ${c.min} to ${c.max}` } : { value: n, text: String(n) };
    }
    case "upper": { const v = t.toUpperCase(); return v.length > c.max ? { error: "Too long" } : { value: v, text: v }; }
    case "list": return pick(ctx.lists[c.list] || [], "in this list. An admin can add it in ECS Configuration");
    case "choice": { const r = pick(c.words ? Object.values(c.words) : c.options, "one of the choices"); if (r.error && c.words && c.words[t.toLowerCase()]) return { value: t.toLowerCase(), text: c.words[t.toLowerCase()] }; return r.error || !c.words ? r : { value: Object.keys(c.words).find((k) => c.words[k] === r.value), text: r.text }; }
    case "words": { const l = t.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean); return { value: l, text: l.join(", ") }; }
    case "time": { const v = readTime(t); return v ? { value: fromEventLocalInput(v, ctx.tz), text: v.replace("T", " ") } : { error: `"${t}" is not a date and time, such as 2027-04-03 18:30` }; }
    case "operator": { const o = ctx.operators.find((x) => same(x.callsign, t)) || one(ctx.operators.filter((x) => same(x.full_name, t))); return o ? { value: o.callsign, text: o.callsign } : { error: `${t} is not in Personnel. Save them there first` }; }
    case "station": { const s = ctx.stations.find((x) => same(x.name, t)) || one(ctx.stations.filter((x) => x.station_id && same(x.station_id, t))); return s ? { value: s.name, text: s.name } : { error: `"${t}" is not in Positions. Save it there first` }; }
    case "frequency": { const l = ctx.frequencies.filter((x) => same(x.name, t)); return l.length === 1 ? { value: l[0].id, text: l[0].name } : { error: l.length ? `There are ${l.length} frequencies with this name` : `"${t}" is not in Frequencies. Save it there first` }; }
    case "waypoint": { const w = ctx.waypoints.find((x) => same(x.name, t)); return w ? { value: w.name, text: w.name } : { error: `"${t}" is not a waypoint on the Map` }; }
    default: return t.length > (c.max || 200000) ? { error: "Too long" } : { value: t, text: t };
  }
}
const one = (l) => (l.length === 1 ? l[0] : null);

/** Cells that somebody copied from a spreadsheet: rows of cells, empty ones too. Cells in quotes can have line breaks in them. */
export function readCells(text, sep = "\t") {
  const src = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n$/, ""), rows = [[]];
  let cell = "", quoted = false, start = true;
  const end = () => { rows.at(-1).push(cell.trim()); cell = ""; start = true; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c !== '"') cell += c; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && start) { quoted = true; start = false; }
    else if (c === sep) end();
    else if (c === "\n") { end(); rows.push([]); }
    else { cell += c; start = false; }
  }
  end();
  return rows;
}
/** A file that a spreadsheet saved: with tabs, commas or semicolons, whichever the first line has most of. */
export function readFile(text) {
  const first = String(text || "").split(/\r?\n/, 1)[0], sep = ["\t", ",", ";"].map((s) => [first.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
  return readCells(text, sep).filter((r) => r.some(Boolean));
}

/** Is this row a line of headings? Then the column of each one, null for a heading that is not known. At least two have to be known, or the only one. */
export function headings(table, row) {
  const used = new Set(), cols = row.map((h) => {
    const n = norm(h), free = (c) => !used.has(c.f);
    const c = n && (table.columns.find((x) => free(x) && (norm(x.label) === n || norm(x.f) === n)) || table.columns.find((x) => free(x) && (x.also || []).some((a) => norm(a) === n)));
    if (c) used.add(c.f);
    return c ? c.f : null;
  });
  return used.size >= Math.min(2, row.filter(Boolean).length) && used.size > 0 && used.size >= row.filter(Boolean).length / 2 ? cols : null;
}

/** As a file for a spreadsheet, which can be loaded again. rows: [{ field: text }] */
export const toCsv = (table, rows) => "\uFEFF" + [table.columns.map((c) => c.label), ...rows.map((r) => table.columns.map((c) => r[c.f] || ""))].map((l) => l.map((x) => (/[",;\t\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(",")).join("\r\n") + "\r\n";

// ------------------------------------------------------------------------------ the rows while they are edited
// { key: for a new one the id that it will get, so that it is never added twice, id: "" for a new one, was: { field: text on the server }, now: { field: text }, theirs: { field: text that somebody else saved meanwhile }, gone: to be deleted, lost: somebody else deleted it }

export const blank = (table, key) => ({ key, id: "", was: {}, now: {}, theirs: {} });
export const changedIn = (table, r) => table.columns.filter((c) => (r.now[c.f] || "") !== (r.was[c.f] || "")).map((c) => c.f);
export const isBlank = (table, r) => !r.id && table.columns.every((c) => !(r.now[c.f] || "").trim());
export const isChanged = (table, r) => (r.id ? r.gone || changedIn(table, r).length > 0 : !isBlank(table, r));

/** The rows with what the server has now. What was edited here stays; when somebody else saved something in that cell, both are kept until a person chooses. */
export function withServer(table, rows, records, ctx) {
  const byId = new Map(records.map((x) => [x.id, Object.fromEntries(table.columns.map((c) => [c.f, toText(c, x[c.f], ctx)]))])), out = [], seen = new Set();
  rows.forEach((row) => {
    // a new one that is there already: it was saved, and only the answer was lost
    const r = !row.id && byId.has(row.key) ? { ...row, id: row.key } : row;
    if (!r.id) { out.push(r); return; }
    const s = byId.get(r.id);
    seen.add(r.id);
    if (!s) { if (changedIn(table, r).length && !r.gone) out.push({ ...r, lost: true }); return; }
    const was = { ...r.was }, now = { ...r.now }, theirs = {};
    table.columns.forEach(({ f }) => {
      if ((now[f] || "") === (was[f] || "") || now[f] === s[f]) { was[f] = now[f] = s[f]; return; }
      if (s[f] !== (was[f] || "")) theirs[f] = s[f];
    });
    out.push({ ...r, was, now, theirs, lost: false });
  });
  const fresh = records.filter((x) => !seen.has(x.id)).map((x) => ({ key: x.id, id: x.id, was: byId.get(x.id), now: { ...byId.get(x.id) }, theirs: {} })), mine = out.filter((r) => !r.id);
  return [...out.filter((r) => r.id), ...fresh, ...mine];
}

/** What is wrong with the rows that changed: { key: { field: text } }, field "" for the whole row. */
export function problems(table, rows, ctx) {
  const out = {}, put = (r, f, text) => { (out[r.key] ||= {})[f] ||= text; }, live = rows.filter((r) => !r.gone && !isBlank(table, r));
  live.filter((r) => isChanged(table, r) || r.lost).forEach((r) => {
    if (r.lost) { put(r, "", `Somebody else deleted this ${table.one}`); return; }
    const changed = r.id ? changedIn(table, r) : table.columns.map((c) => c.f);
    table.columns.filter((c) => changed.includes(c.f)).forEach((c) => { const x = fromText(c, r.now[c.f], ctx); if (x.error) put(r, c.f, x.error); });
    Object.keys(r.theirs || {}).forEach((f) => put(r, f, `Somebody else saved ${r.theirs[f] ? `"${r.theirs[f]}"` : "an empty cell"} here. Which one counts?`));
    table.unique.filter((f) => changed.includes(f) && (r.now[f] || "").trim()).forEach((f) => { if (live.some((x) => x !== r && same(x.now[f], r.now[f]))) put(r, f, `There is another ${table.one} with "${r.now[f].trim()}"`); });
    if (changed.some((f) => ["position_source", "waypoint_name", "latitude", "longitude", "tracking_identifier"].includes(f))) {
      const src = sourceOf(r);
      if (src === "None" && !!(r.now.latitude || "").trim() !== !!(r.now.longitude || "").trim()) put(r, (r.now.latitude || "").trim() ? "longitude" : "latitude", "A position needs both");
      if (src === "Manual" && (!(r.now.latitude || "").trim() || !(r.now.longitude || "").trim())) put(r, (r.now.latitude || "").trim() ? "longitude" : "latitude", "A manual position needs both");
      if (src === "Waypoint" && !(r.now.waypoint_name || "").trim()) put(r, "waypoint_name", "Choose the waypoint");
      if (src === "APRS.fi" && !(r.now.tracking_identifier || "").trim()) put(r, "tracking_identifier", "Needed for APRS.fi");
    }
    for (const [a, b] of [["start_time", "end_time"], ["start_datetime", "end_datetime"]]) { const x = readTime(r.now[a] || ""), y = readTime(r.now[b] || ""); if (x && y && y <= x && (changed.includes(a) || changed.includes(b))) put(r, b, "This is not after the start"); }
  });
  return out;
}

/** Coordinates without a source were typed in: that is a manual position. */
export const sourceOf = (r) => { const s = (r.now.position_source || "").trim(); return (!s || s === "None") && (r.now.latitude || "").trim() && (r.now.longitude || "").trim() && ((r.now.latitude || "") !== (r.was.latitude || "") || (r.now.longitude || "") !== (r.was.longitude || "")) ? "Manual" : s || "None"; };

/**
 * For the server: { rows: [{ key, id, set: { field: value }, was: { field: value } }], gone: [{ key, id, was }] }. was: what those cells had when they were
 * loaded, so that the server refuses when somebody changed them since. Only without problems().
 */
export function toSave(table, rows, records, ctx) {
  const byId = new Map(records.map((x) => [x.id, x])), plain = (v) => (v === undefined || v === null ? "" : v);
  const out = { rows: [], gone: [] };
  rows.filter((r) => isChanged(table, r)).forEach((r) => {
    const rec = byId.get(r.id);
    if (r.gone) { out.gone.push({ key: r.key, id: r.id, was: Object.fromEntries(table.columns.map((c) => [c.f, plain(rec?.[c.f])])) }); return; }
    const set = {}, was = {};
    table.columns.filter((c) => (r.id ? (r.now[c.f] || "") !== (r.was[c.f] || "") : (r.now[c.f] || "").trim())).forEach((c) => { set[c.f] = fromText(c, r.now[c.f], ctx).value; if (r.id) was[c.f] = plain(rec?.[c.f]); });
    // where it is, as on the page itself: a waypoint gives the coordinates, and without a source there are none
    if (["position_source", "waypoint_name", "latitude", "longitude"].some((f) => f in set)) {
      const src = sourceOf(r), w = src === "Waypoint" ? ctx.waypoints.find((x) => same(x.name, r.now.waypoint_name)) : null;
      if (table.columns.some((c) => c.f === "position_source")) {
        set.position_source = src;
        if (w) { set.latitude = w.lat; set.longitude = w.lng; }
        if (src === "None") { set.latitude = null; set.longitude = null; }
        if (src !== "Waypoint" && table.columns.some((c) => c.f === "waypoint_name")) set.waypoint_name = "";
      }
    }
    out.rows.push({ key: r.key, id: r.id, set, was });
  });
  return out;
}
