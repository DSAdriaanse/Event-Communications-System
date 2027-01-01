// What net control tells a station that has no internet, as plain text. The way back of lib/exchange.js, with the same check codes. Pure.
//
//   ECSU1 02-U5 K7QXP FROM 4 31DEC 1425 7 LINES FOR CASA BLANCA BY TEST1 *7KQ
//   1 MSG 31DEC 1420 PRIORITY | Net Control | Road washed out at mile 47 *K1B
//   2 BUL 31DEC 1400 PRIORITY | TEST1 | 3 | All Operators | Storm watch | Wind and rain above 7000 feet until midnight *8RD
//   3 GOT 02-A7 417 *3M0
//   4 REQ En Route | Water: 20 gallons | 31DEC 1415 *Q2M
//   5 DUE 31DEC 42/1530 117/1542 *9XT
//   6 NEXT 88 *W2C
//   7 GONE 12 *0RV
//   END 02-U5
//
// 02-U5 is the 5th update for station 02. FROM 4: it has only what changed since the 4th; FROM 0: it has everything. The server keeps what
// was in each update, so a difference is taken from what the station has, not from what net control thinks it has.
//
//   DUE   bibs expected at this station, with the time (the same as on Timing)     NEXT  expected next, no time yet: still at the station before, or no pace known
//   MAYBE should have been reported at the station before by now, but was not: may be on the way here all the same, with the time that would be
//   GONE  no longer expected here     POS   last known: station code, entry, day, bib/time     NOPOS  not known anymore
//   CUT closing times, REQ this station's requests, ASG who is assigned, FRQ frequencies: always the whole list, "NONE" when it is empty
//   BUL bulletins: time and priority, from, number, to, subject, text, "-" for what is empty. Only ever added
//   MSG messages for this station, for an operator who is assigned there, or for everybody, GOT sheets of this station that net control has, with the confirmation code: only ever added
import { bibIn, bibOut, checkCode, clock, day, eventCode, flat, plain, sameCode, when, WORD, wrap } from "./exchange.js";
import { stationCode } from "./relay.js";
import { endOf, stillCounts } from "./bulletins.js";
import { DEFAULTS } from "./watch.js";

const LISTS = ["REQ", "CUT", "ASG", "FRQ"], ADDED = ["BUL", "MSG", "GOT"], BIBS = 7, MIN = 60000;
export const MESSAGE_HOURS = 12;
const byBib = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const minute = (ms) => Math.round(ms / MIN) * MIN;
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

const ENTITY = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
/** The text of what was written with the rich text editor. Pictures cannot be sent. */
export function textOf(html) {
  return String(html || "").replace(/<img[^>]*>/gi, " (picture, not sent) ").replace(/<\/t[dh]>(?=\s*<t[dh])/gi, " - ").replace(/<li[^>]*>/gi, "- ").replace(/<br[^>]*>|<\/(p|h\d|li|tr|div|blockquote)>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, /^x/i.test(n) ? parseInt(n.slice(1), 16) : Number(n)))).replace(/&(nbsp|lt|gt|quot|apos|amp);/g, (_, n) => ENTITY[n]).split("\n").map((x) => x.trim()).filter((x) => x && x !== "-").join(" / ");
}

export const OFF = "WITHDRAWN: ";
/** A bulletin that does not count anymore is a line of its own, because lines are only ever added: a station that had it gets that one too. */
function bulletinLine(b, all, time) {
  const end = endOf(b, all), head = (at) => `${time(at)} ${(b.priority || "Routine").toUpperCase()}`;
  return (end ? [head(b.withdrawn_at || b.created_date), b.withdrawn_by || b.from_name || "Net Control", b.message_number, b.to, `${OFF}${b.subject}`, [end, b.withdrawn_why].filter(Boolean).join(". ")]
    : [head(b.created_date), b.from_name || "Net Control", b.message_number, b.to, b.subject, textOf(b.message)]).map((x) => plain(x) || "-").join(" | ");
}

/** [what, when] of a request, as in an update. */
export function requestParts(r, tz) {
  const at = r.made_at || r.created_date;
  return [plain(`${r.type}: ${r.quantity ? `${r.quantity} ${r.unit || ""} ` : ""}${r.item}`.slice(0, 80)), isNaN(Date.parse(at)) ? "" : `${day(at, tz)} ${clock(at, tz)}`];
}

/**
 * All that a station should know now: { due: { bib: ms, 0 without a time, or -ms for MAYBE }, pos: { bib: "code WORD ms" } or null, MSG, GOT, REQ, CUT, ASG, FRQ: [text] }.
 * BUL, like MSG: [text]. since: when the update that this one starts from was made (ms), so that nothing after it is left out, however long ago.
 * rows: from watchAll (lib/watch.js). everyone: with the last known position of every participant.
 */
export function stateFor({ station, stations, rows, participants, races, stops, requests, logs, assignments, frequencies, forms, bulletins = [], everyone, since = Infinity, tz, t }) {
  const time = (iso) => (isNaN(Date.parse(iso)) ? "" : `${day(iso, tz)} ${clock(iso, tz)}`), line = (...parts) => parts.map(plain).filter(Boolean).join(" | "), old = (a, b) => (a < b ? -1 : 1);
  const due = {}, pos = everyone ? {} : null, newest = {};
  rows.forEach(({ p, race, w }) => {
    if (w.level === "waiting") return;
    const reach = (s) => w.from + ((s.mile - w.mile) / w.pace) * 60 * MIN;
    // Timing looks for somebody who would get here after it closed at the next station, but this is where they come first
    const late = w.skipped?.[0]?.station_id === station.id ? w.skipped[0] : null;
    if (late) due[bibOut(p.bib_number)] = minute(reach(late));
    else if (w.next?.station_id === station.id) due[bibOut(p.bib_number)] = w.due && w.level !== "in" ? minute(w.due) : 0;
    else if (w.due && w.level !== "in") {
      // a station that missed them, or cannot report, must not hide them from the next one
      const first = w.skipped?.[0] || w.next, ahead = stops.filter((s) => s.race_id === race.id && s.position >= first.position).sort((a, b) => a.position - b.position);
      const here = ahead.find((s, i) => i && s.station_id === station.id && t - reach(ahead[i - 1]) >= (race.late_min || DEFAULTS.late_min) * MIN);
      if (here) due[bibOut(p.bib_number)] = -minute(reach(here));
    }
  });
  if (everyone) participants.forEach((p) => {
    const word = WORD[p.status] || WORD[p.last_sighting_type] || (p.current_location_station_id ? "SEEN" : ""), at = Date.parse(p.last_update_date), st = stations.find((s) => s.id === p.current_location_station_id);
    if (word && word !== "COMMENT" && at) pos[bibOut(p.bib_number)] = `${st ? stationCode(st.station_id, st.name) : "-"} ${word} ${minute(at)}`;
  });
  [...forms].sort((a, b) => old(a.at, b.at)).forEach((f) => { if (f.sheet && f.station_name === station.name) newest[f.sheet] = f; });
  const here = (a) => (a.station_id ? a.station_id === station.id : a.station_name === station.name);
  const current = assignments.filter((a) => here(a) && !["Cancelled", "Completed"].includes(a.status)), people = new Set(current.map((a) => String(a.operator_callsign || "").toUpperCase()));
  const forUs = (m) => m.to_station === "ALL NET" || m.to_station === station.name || people.has(String(m.to_station || "").toUpperCase()), from = Math.min(since, t - MESSAGE_HOURS * 60 * MIN);
  return {
    due, pos,
    // for the server: a station that says it has this update has these (entries.js, toldByText)
    bulletins: bulletins.filter(stillCounts).map((b) => b.id),
    BUL: [...bulletins].sort((a, b) => old(a.created_date, b.created_date)).map((b) => bulletinLine(b, bulletins, time)),
    MSG: logs.filter((m) => m.type === "communication" && forUs(m) && m.from_station !== station.name && Date.parse(m.created_date) > from)
      .sort((a, b) => old(a.created_date, b.created_date)).map((m) => line(`${time(m.created_date)} ${(m.priority || "Routine").toUpperCase()}`, m.from_station || m.from_callsign || "Net Control", m.content)),
    GOT: Object.values(newest).filter((f) => !f.missing).slice(-100).map((f) => `${plain(f.sheet)} ${plain(f.code)}`),
    REQ: requests.filter((r) => r.station_name === station.name).sort((a, b) => old(a.made_at || a.created_date, b.made_at || b.created_date)).map((r) => line(r.status, ...requestParts(r, tz), r.priority && r.priority !== "Routine" ? r.priority : "")),
    CUT: stops.filter((s) => s.station_id === station.id && Date.parse(s.cutoff)).sort((a, b) => Date.parse(a.cutoff) - Date.parse(b.cutoff)).map((s) => line(time(s.cutoff), races.find((r) => r.id === s.race_id)?.name, `mile ${s.mile}`)),
    ASG: current.map((a) => line(a.operator_callsign, a.role, [time(a.start_time), time(a.end_time)].filter(Boolean).join(" to "))).sort(),
    FRQ: frequencies.map((f) => line(Number(f.frequency_mhz) ? Number(f.frequency_mhz).toFixed(4) : f.frequency_mhz, f.name, f.use && `use ${f.use}`, f.repeater_offset && `offset ${f.repeater_offset}`, f.tone && `tone ${f.tone}`, f.mode && `mode ${f.mode}`)),
  };
}

/** The lines that make `next` out of `base` (null: out of nothing). [] when nothing changed. */
export function changes(base, next, tz) {
  const out = [], iso = (ms) => new Date(ms).toISOString();
  const add = (word, list) => chunks(list, BIBS).forEach((c) => out.push(`${word} ${c.join(" ")}`));
  ADDED.forEach((k) => next[k].filter((x) => !base?.[k]?.includes(x)).forEach((x) => out.push(`${k} ${x}`)));
  const list = (k) => { if (JSON.stringify(base?.[k] || []) !== JSON.stringify(next[k])) (next[k].length ? next[k] : ["NONE"]).forEach((x) => out.push(`${k} ${x}`)); };
  list("REQ");
  const grouped = (now, was, headOf, itemOf) => { const g = new Map(); Object.keys(now).filter((b) => now[b] !== was[b]).sort(byBib).forEach((b) => { const h = headOf(now[b]); g.set(h, [...(g.get(h) || []), itemOf(b, now[b])]); }); return g; };
  const was = base?.due || {}, due = grouped(next.due, was, (v) => (v ? `${v < 0 ? "MAYBE" : "DUE"} ${day(iso(Math.abs(v)), tz)}` : "NEXT"), (b, v) => (v ? [b, v] : [b, 0]));
  due.forEach((items, h) => add(h, items.sort((a, b) => Math.abs(a[1]) - Math.abs(b[1])).map(([b, v]) => (v ? `${b}/${clock(iso(Math.abs(v)), tz)}` : b))));
  add("GONE", Object.keys(was).filter((b) => !(b in next.due)).sort(byBib));
  ["CUT", "ASG", "FRQ"].forEach(list);
  const pos = base?.pos || {};
  if (next.pos) {
    grouped(next.pos, pos, (v) => { const [code, word, ms] = v.split(" "); return `POS ${code} ${word} ${day(iso(Number(ms)), tz)}`; }, (b, v) => `${b}/${clock(iso(Number(v.split(" ")[2])), tz)}`).forEach((items, h) => add(h, items));
    add("NOPOS", Object.keys(pos).filter((b) => !(b in next.pos)).sort(byBib));
  } else if (base?.pos) out.push("NOPOS ALL");
  return out.map((text, i) => ({ n: i + 1, text }));
}

export const updateRef = (station, number) => `${stationCode(station.station_id, station.name)}-U${number}`;

/** The text to send. lines: from changes(). only: line numbers that the station asked for again. */
export function writeUpdate({ ref, eventId, base, tz, station, by, lines, sentAt, only }) {
  const head = `ECSU1 ${ref} ${eventCode(eventId)} FROM ${base} ${day(sentAt, tz)} ${clock(sentAt, tz)} ${lines.length} LINES FOR ${plain(station).toUpperCase() || "-"} BY ${plain(by).replace(/\s/g, "").toUpperCase() || "-"}`;
  const chosen = only?.length ? lines.filter((l) => only.includes(l.n)) : lines;
  return [wrap(`${head} *${checkCode(head)}`), ...chosen.map((l) => wrap(`${l.n} ${l.text} *${checkCode(`${ref} ${l.n} ${l.text}`)}`)), `END ${ref}`].join("\n") + "\n";
}

const HEAD = /(ECSU(\d+) (([0-9A-Z]+)-U(\d{1,5})) ([0-9A-Z]{5}) FROM (\d{1,5}) (\d{2}[A-Z]{3}) (\d{4}) (\d{1,3}) LINES FOR (.+) BY (\S+)) \*([0-9A-Z]{3})(?![^ ])/i;
const LINE = /(?<![^ ])(\d{1,3}) ((?:BUL|MSG|GOT|REQ|DUE|MAYBE|NEXT|GONE|CUT|ASG|FRQ|POS|NOPOS) .*?) \*([0-9A-Z]{3})(?![^ ])/gi;

/** { error } or { ref, number, base, sentAt (ms), station, by, total, lines: { n: text }, missing: [n] }. Text around it is ignored. */
export function readUpdate(raw, { eventId, tz, now }) {
  const text = flat(String(raw || "").split(/\r?\n/).map((l) => l.replace(/^[>\s]+/, "")).join(" ")), starts = [...text.matchAll(/(?<![^ ])ECSU\d+ /gi)].map((m) => m.index);
  if (!starts.length) return { error: /(?<![^ ])ECS\d+ /i.test(text) ? "This is a message from a station to net control, not an update. Net control loads it on Station Data Entry." : "There is no update from net control in this text." };
  const refs = new Set(starts.map((i) => (text.slice(i).split(" ")[1] || "").toUpperCase()));
  if (refs.size > 1) return { error: `There are ${refs.size} updates in this text. Load them one at a time.` };
  const end = text.slice(starts[0]).search(/ \*[0-9A-Z]{3}(?![^ ])/i), h = HEAD.exec(text.slice(starts[0], starts[0] + end + 5));
  if (!h || !sameCode(h[13], checkCode(h[1]))) return { error: "The first line is damaged. Ask for the update again." };
  if (h[2] !== "1") return { error: "This update comes from a newer version of ECS than this device has." };
  if (h[6].toUpperCase() !== eventCode(eventId)) return { error: `This update is for another event (${h[6].toUpperCase()}, not ${eventCode(eventId)}).` };
  const ref = h[3].toUpperCase(), total = Number(h[10]), lines = {};
  LINE.lastIndex = 0;
  for (let m; (m = LINE.exec(text));) {
    const n = Number(m[1]);
    if (n < 1 || n > total || !sameCode(m[3], checkCode(`${ref} ${m[1]} ${m[2]}`))) { LINE.lastIndex = m.index + 1; continue; }
    lines[n] ||= m[2];
  }
  return { ref, number: Number(h[5]), base: Number(h[7]), sentAt: when(h[8], h[9], tz, now), station: h[11].toUpperCase(), by: h[12] === "-" ? "" : h[12].toUpperCase(), total, lines, missing: missingOf(total, lines) };
}
export const missingOf = (total, lines) => Array.from({ length: total }, (_, i) => i + 1).filter((n) => !lines[n]);

const EMPTY = { due: {}, pos: null, BUL: [], MSG: [], GOT: [], REQ: [], CUT: [], ASG: [], FRQ: [] };
/** What the station knows after an update. base: what it knew at the update this one starts from, or null. texts: all its lines, in order. */
export function apply(base, texts, { tz, now }) {
  const s = { ...structuredClone(EMPTY), ...structuredClone(base || EMPTY) }, fresh = new Set();
  const times = (date, items, put) => items.forEach((x) => { const i = x.lastIndexOf("/"), at = when(date, x.slice(i + 1), tz, now); if (i > 0 && at) put(x.slice(0, i).toUpperCase(), at); });
  texts.forEach((text) => {
    const i = text.indexOf(" "), k = text.slice(0, i).toUpperCase(), rest = text.slice(i + 1), items = rest.split(" ");
    if (ADDED.includes(k)) { if (!s[k].includes(rest)) s[k].push(rest); }
    else if (LISTS.includes(k)) { if (!fresh.has(k)) { fresh.add(k); s[k] = []; } if (rest.toUpperCase() !== "NONE") s[k].push(rest); }
    else if (k === "DUE") times(items[0], items.slice(1), (b, at) => { s.due[b] = at; });
    else if (k === "MAYBE") times(items[0], items.slice(1), (b, at) => { s.due[b] = -at; });
    else if (k === "NEXT") items.forEach((b) => { s.due[b.toUpperCase()] = 0; });
    else if (k === "GONE") items.forEach((b) => { delete s.due[b.toUpperCase()]; });
    else if (k === "POS") { s.pos ||= {}; times(items[2], items.slice(3), (b, at) => { s.pos[b] = `${items[0].toUpperCase()} ${items[1].toUpperCase()} ${at}`; }); }
    else if (k === "NOPOS") { if (rest.toUpperCase() === "ALL") s.pos = null; else items.forEach((b) => { delete s.pos?.[b.toUpperCase()]; }); }
  });
  return s;
}
/** The bib as people write it. */
export const bibName = bibIn;
