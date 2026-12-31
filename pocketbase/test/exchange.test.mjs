#!/usr/bin/env node
// A station's entries as text for the radio, and back (app/src/lib/exchange.js). No server needed.
import { checkCode, eventCode, lineId, linesOf, namesIn, numbers, plain, readMessage, stationOfMessage, writeMessage as write } from "../../app/src/lib/exchange.js";
import { stationCode } from "../../app/src/lib/relay.js";
const writeMessage = ({ entries, ...m }) => write({ ...m, lines: linesOf(entries, m.tz) });
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const ok = (what, v, got) => is(what, !!v || (got ?? false), true);
const tz = "America/Phoenix", now = Date.parse("2027-01-01T08:00:00Z"), at = (m) => new Date(now - m * 60e3).toISOString(), eventId = "k7qxp4abcdefghi";       // 01:00 on 1 January in Arizona
const bib = (b, m, type = "In", comment = "") => ({ clientId: `b${b}${type}${m}`, bib: b, type, at: at(m), comment });
const req = (item, m, priority = "Routine", x) => ({ clientId: `r${m}`, kind: "request", at: at(m), data: { type: "Water", item, priority, ...x } }), msg = (content, m, priority = "Routine") => ({ clientId: `m${m}`, kind: "log", at: at(m), data: { type: "communication", content, priority } });
const entries = [bib("42", 90), bib("117", 88), bib("42", 30, "Out"), bib("a5", 20, "DNF", "Left knee; wants a ride"), req("20 gallons", 45, "Urgent", { notes: "for the cups" }), req("Ice", 200, "Emergency", { quantity: 3, unit: "bags" }), msg("Road washed out at mile 47", 25)];
const base = { sheet: "02-A7", eventId, tz, station: "Casa Blanca", by: "k6 dsa", entries, sentAt: at(0) }, text = writeMessage(base), read = (t, x) => readMessage(t, { eventId, tz, now, ...x });
console.log(text);
const m = read(text), bibs = (x) => x.rows.filter((r) => r.kind === "bib").map((r) => `${r.bib} ${r.type} ${new Date(r.at).toISOString()}`);
is("the header", [m.sheet, m.station, m.by, m.total, m.missing, m.sentAt], ["02-A7", "CASA BLANCA", "K6DSA", 7 - 1, [], now]);
is("bibs with type and time, over midnight and New Year", bibs(m), [`42 In ${at(90)}`, `117 In ${at(88)}`, `42 Out ${at(30)}`, `A5 DNF ${at(20)}`]);
is("a comment", m.rows.find((r) => r.bib === "A5").comment, "Left knee; wants a ride");
is("requests, the emergency first", m.rows.filter((r) => r.kind === "request").map((r) => [r.type, r.item, r.priority, r.notes, r.at]), [["Water", "3 bags Ice", "Emergency", "", now - 200 * 60e3], ["Water", "20 gallons", "Urgent", "for the cups", now - 45 * 60e3]]);
is("a message", m.rows.filter((r) => r.kind === "message").map((r) => [r.text, r.priority]), [["Road washed out at mile 47", "Routine"]]);
ok("no line is longer than 72", text.split("\n").every((l) => l.length <= 72));
ok("only plain characters", /^[\x20-\x7e\n]*$/.test(text));

const all = (t, x) => { const r = read(t, x); return r.error || [r.got.length, r.missing]; };
is("text around it, quoted by a mail program", all(`Hi net,\nhere is ours\n\n${text.split("\n").map((l) => `> ${l}`).join("\r\n")}\n73 de K6DSA`), [6, []]);
is("all on one line, or broken off elsewhere", [all(text.replace(/\n/g, " ")), all(text.replace(/ /g, (c, i) => (i % 3 ? " " : "\n")))], [[6, []], [6, []]]);
is("all in capitals or small letters", [all(text.toUpperCase()), all(text.toLowerCase())], [[6, []], [6, []]]);
is("twice in the same mail", all(text + text), [6, []]);
is("a wrong bib: that line only", all(text.replace("42/2330", "43/2330")), [5, [3]]);
is("a damaged check code does not take the next line with it", (() => { const l = text.split("\n"), i = l.findIndex((x) => /^3 IN/.test(x)); l[i] = l[i].replace(/\*(...)$/, "*#$1"); return all(l.join("\n")); })(), [5, [3]]);
is("a line that is gone, and the end", all(text.split("\n").filter((l) => !/^(4|END)/.test(l)).join("\n")), [5, [4]]);
ok("a damaged header", /first line is damaged/.test(read(text.replace("02-A7 K7QXP", "02-A1 K7QXP")).error));
is("another event", read(text, { eventId: "zzzzz4abcdefghi" }).error, "This message is for another event (K7QXP, not ZZZZZ).");
ok("something else", /no ECS message/.test(read("Hello, bib 42 is in at 1405").error) && /no ECS message/.test(read("").error));
ok("a newer version", /newer version/.test(read((() => { const h = text.split(" *")[0].replace(/\s+/g, " ").replace("ECS1", "ECS2"); return `${h} *${checkCode(h)}`; })()).error));
const other = writeMessage({ ...base, sheet: "05-A1", station: "Santa Rita" });
ok("two messages", /2 messages/.test(read(text + other).error));
is("a line of another sheet is not taken", all(text.split("\n").map((l) => (/^4 /.test(l) ? other.split("\n").find((x) => /^4 /.test(x)) : l)).join("\n")), [5, [4]]);
const part = read(writeMessage({ ...base, only: [3, 5] }));
is("only the lines that were asked for", [part.total, part.got, part.missing], [6, [3, 5], [1, 2, 4, 6]]);

const odd = [bib("7 b", 3), bib("x/9", 3), bib("99%", 3), msg("Temp > 100\u00b0 | \u201chot\u201d *now*\nS\u00e3o Jos\u00e9 \u2013 ok", 2), req("Caf\u00e9", 1)], o = read(writeMessage({ ...base, entries: odd }));
is("bibs with other characters", o.rows.filter((r) => r.kind === "bib").map((r) => r.bib), ["7 B", "X/9", "99%"]);
is("text with other characters stays readable", [o.missing, o.rows.find((r) => r.kind === "message").text], [[], "Temp over 100? / \"hot\" xnowx Sao Jose - ok"]);
const many = Array.from({ length: 250 }, (_, i) => bib(String(i + 1), 600 - i)), big = writeMessage({ ...base, entries: many });
is("250 bibs", [read(big).rows.length, read(big).missing.length, linesOf(many, tz).length], [250, 0, 36]);
console.log(`     250 bibs: ${big.length} characters`);
is("a text with something like a line in it", read(writeMessage({ ...base, entries: [msg("Said: 2 IN 31DEC 42/1405 *ABC and 1 MSG 31DEC 1200 ROUTINE", 5), bib("8", 4)] })).rows.map((r) => r.kind), ["bib", "message"]);

// noise: characters change on the way
let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, truth = new Set(read(big).rows.map((r) => `${r.bib}|${r.at}`));
let wrong = 0, good = 0, lost = 0;
for (let i = 0; i < 400; i++) { const r = read([...big].map((c) => (rnd() < 0.002 && c !== "\n" ? "0123456789ABCDEFG/ *|"[Math.floor(rnd() * 21)] : c)).join("")); if (r.error) { lost++; continue; } r.rows.forEach((x) => (truth.has(`${x.bib}|${x.at}`) ? good++ : wrong++)); }
console.log(`     400 noisy copies: ${good} bibs right, ${wrong} wrong, ${lost} with a damaged header`);
ok("noise costs lines, but gives no wrong bibs", wrong === 0 && good > 60000, [wrong, good]);

const st = [{ id: "a", name: "Casa Blanca", station_id: "02" }, { id: "b", name: "Caf\u00e9 Santa Rita", station_id: "05" }, { id: "c", name: "Freeman", station_id: "05" }];
is("which station", [m, { sheet: "05-A1", station: "CAFE SANTA RITA" }, { sheet: "02-B1", station: "RENAMED" }, { sheet: "05-A1", station: "RENAMED" }].map((x) => stationOfMessage(x, st, stationCode)?.id ?? null), ["a", "b", "a", null]);
const people = [{ runner_name: "Maria Fernandez", bib_number: "42" }, { runner_name: "Al Roe", bib_number: "7" }, { runner_name: "Unknown", bib_number: "9" }, { runner_name: "Water", bib_number: "8" }];
is("names in a free text", namesIn([msg("fernandez has a blister, Al Roe is fine", 1), req("Water", 1)], people).map((p) => p.bib), ["42", "7", "8"].slice(0, 2).concat(["8"]));
is("no names", namesIn([msg("Bib 42 has a blister, unknown cause", 1)], people), []);
const idOf = (m) => m.rows.map((r, i) => lineId(eventId, m.sheet, r, i)), twice = idOf(read(big));
ok("every line has an id of its own, the same each time", new Set(twice).size === 250 && twice.every((x) => /^[a-z0-9]{15}$/.test(x)) && JSON.stringify(idOf(read(big.toLowerCase()))) === JSON.stringify(twice), twice.slice(0, 3));
is("line numbers", [numbers("3, 7-9"), numbers("lines 2 and 4"), numbers(""), numbers("9-3")], [[3, 7, 8, 9], [2, 4], [], [9]]);
is("plain", [plain(" a\n b "), plain(null), eventCode("abcdefgh")], ["a b", "", "ABCDE"]);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
