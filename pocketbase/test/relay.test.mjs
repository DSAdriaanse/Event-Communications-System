#!/usr/bin/env node
// When a phone without a connection asks for help from the radio operator (app/src/lib/relay.js), and quiet stations. No server needed.
import { mustAsk, offlineLevel, relayList, sheetCode, stationCode, toRelay } from "../../app/src/lib/relay.js";
import { quietStations } from "../../app/src/lib/watch.js";
import { createRequire } from "node:module";
const server = createRequire(import.meta.url)("../pb_hooks/lib/entries.js");
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const T = Date.parse("2027-04-09T12:00:00Z"), ago = (m) => new Date(T - m * 60e3).toISOString();
const bib = (n, m, x) => ({ clientId: `b${n}`, bib: String(n), type: "In", at: ago(m), queued: T - m * 60e3, ...x });
const req = (n, m, priority = "Routine", x) => ({ clientId: `r${n}`, kind: "request", at: ago(m), queued: T - m * 60e3, data: { type: "Water", item: "x", priority }, ...x });
const ids = (l) => l.map((e) => e.clientId);

is("order: requests with emergencies first, bibs by time", (({ requests, bibs }) => [ids(requests), ids(bibs)])(relayList([bib(2, 5), req(1, 30), bib(1, 10), req(2, 3, "Emergency"), { kind: "check", clientId: "c", at: ago(1), data: {} }])), [["r2", "r1"], ["b1", "b2"]]);
is("what was read out is not on the next sheet", ids(toRelay([bib(1, 5, { relayed: ago(1) }), bib(2, 4), bib(3, 3, { refused: "no" })])), ["b2"]);
is("warnings: fine, paper after 15 min, radio after 60", [[bib(1, 14)], [bib(1, 15)], [bib(1, 60)], [bib(1, 90, { relayed: ago(1) })], []].map((l) => offlineLevel(l, {}, T)), [0, 1, 2, 0, 0]);
is("20 entries are too many for a phone alone", offlineLevel(Array.from({ length: 20 }, (_, i) => bib(i, 1)), {}, T), 1);
is("times set for the event", [offlineLevel([bib(1, 14)], { offline_paper_min: 10 }, T), offlineLevel([bib(1, 14)], { offline_paper_min: 5, offline_radio_min: 12 }, T)], [1, 2]);
is("a late entry typed with its old time does not count as waiting long", offlineLevel([bib(1, 300, { queued: T })], {}, T), 0);
is("still needed? only for old requests, not emergencies or what was read out", [req(1, 31), req(1, 29), req(1, 90, "Emergency"), req(1, 90, "Urgent", { relayed: ago(5) }), req(1, 90, "Routine", { confirmed: true }), bib(1, 90)].map((e) => mustAsk(e, T)), [true, false, false, false, false, false]);
const names = [["AS-01", "Freeman"], ["", "Casa Blanca"], ["", "Freeman"], ["Aid Station 12", "Tortilla Mountain Water Drop"], ["", ""], ["b1", "x"]];
is("station codes", names.map((n) => stationCode(...n)), ["AS01", "CB", "FREE", "TMWD", "X", "B1"]);
is("the server makes the same ones", names.map((n) => server.stationCode(...n)), names.map((n) => stationCode(...n)));

const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
mem.ecs_relay = JSON.stringify({ prefixes: { "e:s": { prefix: "CB-A", sure: true } } });
const st = { id: "s", name: "Casa Blanca" };
is("one after the other", [sheetCode("e", st), sheetCode("e", st)], ["CB-A1", "CB-A2"]);
const made = sheetCode("e2", st);
is("without a prefix from the server: three letters, and it keeps them", [/^CB-[A-HJ-NP-Z]{3}1$/.test(made), sheetCode("e2", st) === made.replace(/1$/, "2")], [true, true]);

const row = (id) => ({ w: { level: "overdue", next: { station_id: id } } });
is("quiet stations", quietStations([row("A"), row("B"), row("C"), row("D"), row("D"), row("D")], 3, { A: ago(44), B: ago(46), D: ago(1) }, T), [{ station_id: "B", count: 1, silent: 46 * 60e3 }, { station_id: "C", count: 1, silent: null }, { station_id: "D", count: 3, silent: 60e3 }]);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
