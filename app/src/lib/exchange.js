// A station's entries as plain text, to send by any program that carries text: Winlink, VARA, fldigi, a USB stick. Pure.
//
//   ECS1 02-A7 K7QXP 31DEC 1425 4 LINES FROM CASA BLANCA BY K6DSA *7KQ
//   1 REQ 31DEC 1415 URGENT | Water | 20 gallons | for the cups *Q2M
//   2 IN 31DEC 42/1405 117/1407 88/1412 *3M0
//   3 OUT 31DEC 42/1419 | limping *9XT
//   4 MSG 31DEC 1420 ROUTINE | Road washed out at mile 47 *K1B
//   END 02-A7
//
// The other way, from net control to a station: lib/update.js.
// 02-A7 is the sheet code (lib/relay.js), K7QXP the event. Times are on the event's clock. Every line ends with a check code over the sheet
// code, its own number and its text, so a line that was garbled, or belongs to another message, is not taken. Capitals, spaces and where the
// text is broken off do not matter, because mail programs change those. Participants are only ever a bib number.
import { LOG_PRIORITIES, REQUEST_PRIORITIES } from "./choices.js";
import { fromEventLocalInput, toEventLocalInput } from "./eventTime.js";
import { priorityOf, relayList } from "./relay.js";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const WORD = { Seen: "SEEN", In: "IN", Out: "OUT", DNF: "DNF", DNS: "DNS", Completed: "FINISH", Withdrawn: "WITHDRAWN", Comment: "COMMENT" };
const TYPE = Object.fromEntries(Object.entries(WORD).map(([k, v]) => [v, k]));
const PRIORITIES = [...new Set([...REQUEST_PRIORITIES, ...LOG_PRIORITIES])];
const DIGITS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";       // no I, L, O and U, which are misread
const WIDTH = 70, BIBS = 7, DAY = 24 * 3600 * 1000;
export const MAX_ENTRIES = 250;                           // on one sheet; the server takes 300 lines at once

export const flat = (s) => String(s || "").replace(/\s+/g, " ").trim();

/** Three characters that change when the text does: 1 garbled line in 30,000 gets past. */
export function checkCode(text) {
  let c = 0xffff;
  for (const ch of flat(text).toUpperCase()) { c ^= ch.charCodeAt(0) << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return DIGITS[(c >> 10) & 31] + DIGITS[(c >> 5) & 31] + DIGITS[c & 31];
}
export const sameCode = (a, b) => a.toUpperCase().replace(/[IL]/g, "1").replace(/O/g, "0") === b;

/** Only what every program passes on. "|" and "*" mean something here, and mail programs put ">" in front of lines. */
export function plain(s) {
  return flat(String(s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\u2026/g, "...")
    .replace(/\|/g, "/").replace(/\*/g, "x").replace(/>/g, " over ").replace(/</g, " under ").replace(/[^\x20-\x7e\s]/g, "?"));
}
export const bibOut = (b) => String(b).trim().toUpperCase().replace(/[^A-Z0-9._-]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
export const bibIn = (b) => b.toUpperCase().replace(/%([0-9A-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/** Which event a message is for. */
export const eventCode = (eventId) => String(eventId || "").slice(0, 5).toUpperCase();

export const day = (iso, tz) => { const d = toEventLocalInput(iso, tz); return `${d.slice(8, 10)}${MONTHS[Number(d.slice(5, 7)) - 1]}`; };
export const clock = (iso, tz) => toEventLocalInput(iso, tz).slice(11).replace(":", "");
export const wrap = (line) => { const out = []; let cur = ""; for (const w of line.split(" ")) { if (cur && cur.length + 1 + w.length > WIDTH) { out.push(cur); cur = `  ${w}`; } else cur = cur ? `${cur} ${w}` : w; } return [...out, cur].join("\n"); };

/** The numbered lines of a sheet: [{ n, text, ids }]. entries: from lib/outbox.js. */
export function linesOf(entries, tz) {
  const { requests, bibs, messages } = relayList(entries), out = [];
  const add = (parts, list) => out.push({ n: out.length + 1, text: parts.filter((p) => p !== "").join(" | "), ids: list.map((e) => e.clientId) });
  requests.forEach((e) => {
    const d = e.data, item = plain(`${d.quantity ? `${d.quantity} ${d.unit || ""} ` : ""}${d.item}`), notes = plain(d.notes);
    add([`REQ ${day(e.at, tz)} ${clock(e.at, tz)} ${priorityOf(e).toUpperCase()}`, plain(d.type) || "Other", item, notes], [e]);
  });
  let group = null;
  bibs.forEach((e) => {
    const head = `${WORD[e.type] || "SEEN"} ${day(e.at, tz)}`, one = `${bibOut(e.bib)}/${clock(e.at, tz)}`, comment = plain(e.comment);
    if (comment) { add([`${head} ${one}`, comment], [e]); return; }
    // the same kind of entry goes on one line, a few at a time: a garbled line costs only those
    group = out.find((l) => l.head === head && l.ids.length < BIBS && l === out.filter((x) => x.head === head).pop());
    if (group) { group.text += ` ${one}`; group.ids.push(e.clientId); } else { add([`${head} ${one}`], [e]); out[out.length - 1].head = head; }
  });
  messages.forEach((e) => add([`MSG ${day(e.at, tz)} ${clock(e.at, tz)} ${priorityOf(e).toUpperCase()}`, plain(e.data.content)], [e]));
  return out.map(({ n, text, ids }) => ({ n, text, ids }));
}

/** The message. lines: from linesOf. have: the number of the last update that this station has from net control (lib/update.js). only: line numbers that net control asked for again; the others are left out. */
export function writeMessage({ sheet, eventId, tz, station, by, lines, sentAt, only, have }) {
  const head = `ECS1 ${sheet} ${eventCode(eventId)} ${day(sentAt, tz)} ${clock(sentAt, tz)} ${lines.length} LINES FROM ${plain(station).toUpperCase() || "-"} BY ${plain(by).replace(/\s/g, "").toUpperCase() || "-"}${have ? ` HAVE ${have}` : ""}`;
  const chosen = only?.length ? lines.filter((l) => only.includes(l.n)) : lines;
  return [wrap(`${head} *${checkCode(head)}`), ...chosen.map((l) => wrap(`${l.n} ${l.text} *${checkCode(`${sheet} ${l.n} ${l.text}`)}`)), `END ${sheet}`].join("\n") + "\n";
}

/** "31DEC" and "1405" as ms: the year that is closest to now. null when that is not a time. */
export function when(date, hhmm, tz, now) {
  const m = MONTHS.indexOf(date.slice(2).toUpperCase()) + 1, d = Number(date.slice(0, 2)), y = new Date(now).getUTCFullYear(), two = (n) => String(n).padStart(2, "0");
  if (!m || d < 1 || d > 31 || !/^([01]\d|2[0-3])[0-5]\d$/.test(hhmm)) return null;
  return [y - 1, y, y + 1].map((yy) => Date.parse(fromEventLocalInput(`${yy}-${two(m)}-${two(d)}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}`, tz))).filter((t) => !isNaN(t)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] ?? null;
}

const LINE = /(?<![^ ])(\d{1,3}) (REQ|MSG|SEEN|IN|OUT|DNF|DNS|FINISH|WITHDRAWN|COMMENT) (\d{2}[A-Z]{3}) (.*?) \*([0-9A-Z]{3})(?![^ ])/gi;
const HEAD = /(ECS(\d+) (\S+) ([0-9A-Z]{5}) (\d{2}[A-Z]{3}) (\d{4}) (\d{1,3}) LINES FROM (.+) BY (\S+?)(?: HAVE (\d{1,4}))?) \*([0-9A-Z]{3})(?![^ ])/i;

/**
 * Read a message out of whatever was pasted; text around it is ignored.
 * { error } when it cannot be used, else { sheet, station, by, sentAt, total, got: [line numbers], missing: [...], rows }.
 * rows: { line, kind: "request" | "bib" | "message", at (ms), ... } with the names Station Data Entry uses.
 */
export function readMessage(raw, { eventId, tz, now }) {
  const text = flat(String(raw || "").split(/\r?\n/).map((l) => l.replace(/^[>\s]+/, "")).join(" ")), starts = [...text.matchAll(/(?<![^ ])ECS\d+ /gi)].map((m) => m.index);
  if (!starts.length) return { error: /(?<![^ ])ECSU\d+ /i.test(text) ? "This is an update from net control to a station. A station loads it on its Data Exchange page." : "There is no ECS message in this text." };
  const codes = new Set(starts.map((i) => (text.slice(i).split(" ")[1] || "").toUpperCase()));
  if (starts.length > 1 && codes.size > 1) return { error: `There are ${codes.size} messages in this text. Load them one at a time.` };
  const end = text.slice(starts[0]).search(/ \*[0-9A-Z]{3}(?![^ ])/i), h = HEAD.exec(text.slice(starts[0], starts[0] + end + 5));
  if (!h || !sameCode(h[11], checkCode(h[1]))) return { error: "The first line is damaged. Ask for the message, or for its first line, again." };
  if (h[2] !== "1") return { error: "This message comes from a newer version of ECS. Update this server first." };
  if (h[4].toUpperCase() !== eventCode(eventId)) return { error: `This message is for another event (${h[4].toUpperCase()}, not ${eventCode(eventId)}).` };
  const sheet = h[3].toUpperCase(), total = Number(h[7]), rows = [], got = new Set();
  LINE.lastIndex = 0;
  for (let m; (m = LINE.exec(text));) {
    const n = Number(m[1]), kind = m[2].toUpperCase();
    // a line whose code is damaged runs on into the next one: start again just behind its beginning
    if (n < 1 || n > total || !sameCode(m[5], checkCode(`${sheet} ${m[1]} ${m[2]} ${m[3]} ${m[4]}`))) { LINE.lastIndex = m.index + 1; continue; }
    if (got.has(n)) continue;
    const parts = m[4].split("|").map((p) => p.trim()), found = [];
    if (kind === "REQ" || kind === "MSG") {
      const [hhmm, word] = parts[0].split(" "), at = when(m[3], hhmm, tz, now), priority = PRIORITIES.find((p) => p.toUpperCase() === (word || "").toUpperCase()) || "Routine";
      if (at && kind === "REQ" && parts[2]) found.push({ line: n, kind: "request", at, type: parts[1], item: parts[2], priority, notes: parts.slice(3).join(" / ") });
      if (at && kind === "MSG" && parts[1]) found.push({ line: n, kind: "message", at, text: parts.slice(1).join(" / "), priority });
    } else {
      parts[0].split(" ").forEach((x) => { const i = x.lastIndexOf("/"), at = when(m[3], x.slice(i + 1), tz, now); if (i > 0 && at) found.push({ line: n, kind: "bib", at, type: TYPE[kind], bib: bibIn(x.slice(0, i)), comment: parts.slice(1).join(" / ") }); });
      if (found.length !== parts[0].split(" ").length) found.length = 0;
    }
    if (found.length) { got.add(n); rows.push(...found); }
  }
  rows.sort((a, b) => a.line - b.line);
  return { sheet, station: h[8].toUpperCase(), by: h[9] === "-" ? "" : h[9].toUpperCase(), have: Number(h[10]) || 0, sentAt: when(h[5], h[6], tz, now), total, got: [...got].sort((a, b) => a - b), missing: Array.from({ length: total }, (_, i) => i + 1).filter((n) => !got.has(n)), rows };
}

/** The same line of the same message always gets the same id (15 characters), so loading a message twice saves nothing twice. */
export function lineId(eventId, sheet, row, index) {
  const text = [eventId, sheet, row.line, index, row.kind, row.at, row.type, row.bib, row.item, row.text].join("|").toUpperCase(), half = (seed) => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (const ch of text) { const c = ch.charCodeAt(0); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, "0");
  };
  return (half(1).slice(-8) + half(2).slice(-7));
}

/** The station a message is from: by its name, or by the first part of the sheet code when only one station has that. */
export function stationOfMessage(msg, stations, codeOf) {
  const named = stations.filter((s) => plain(s.name).toUpperCase() === msg.station);
  if (named.length === 1) return named[0];
  const coded = stations.filter((s) => codeOf(s.station_id, s.name) === msg.sheet.split("-")[0]);
  return coded.length === 1 ? coded[0] : null;
}

/** Participants' names that somebody typed in a free text. They do not go over the air. */
export function namesIn(entries, participants) {
  const text = ` ${entries.map((e) => [e.comment, e.data?.item, e.data?.notes, e.data?.content].filter(Boolean).join(" ")).join(" ")} `.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
  if (!text.trim()) return [];
  const words = (n) => String(n || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return participants.filter((p) => { const full = words(p.runner_name), last = full.split(" ").pop(); return full && full !== "unknown" && (text.includes(` ${full} `) || (last.length >= 4 && full !== last && text.includes(` ${last} `))); }).map((p) => ({ name: p.runner_name, bib: p.bib_number }));
}

/** "3, 7-9" -> [3, 7, 8, 9] */
export const numbers = (s) => [...new Set(String(s || "").split(/[^0-9-]+/).flatMap((p) => { const [a, b] = p.split("-").map(Number); return !a ? [] : !b || b < a ? [a] : Array.from({ length: Math.min(b - a + 1, 300) }, (_, i) => a + i); }))].sort((x, y) => x - y);
