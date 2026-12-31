#!/usr/bin/env node
// Sections of the sidebar (app/src/lib/sidebar.js). No server needed.
import { arrange, sidebarError } from "../../app/src/lib/sidebar.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const g = (label, items, key = label) => ({ key, label, items }), base = [g("A", ["a1", "a2"]), g("B", ["b1"]), g("C", ["c1"])];
const show = (x) => x.map((s) => `${s.label}:${s.items.join("+")}`).join(" ");
is("nothing saved", show(arrange(base, null)), "A:a1+a2 B:b1 C:c1");
is("a layout from before there was a section B", show(arrange(base, [{ label: "A", items: [{ page: "a2" }, { page: "a1" }] }, { label: "C", items: [{ page: "c1" }] }])), "A:a2+a1 B:b1 C:c1");
is("renamed, own section, page moved", show(arrange(base, [g("Mine", ["b1", "a1"], "own-1"), g("Race", ["a2"], "A"), g("C", ["c1"])])), "Mine:b1+a1 Race:a2 C:c1");
is("a new page goes to its section, also when that was renamed", show(arrange([g("A", ["a1", "a2", "a3"]), ...base.slice(1)], [g("Race", ["a2", "a1"], "A"), g("B", ["b1"]), g("C", ["c1"])])), "Race:a2+a1+a3 B:b1 C:c1");
is("unknown pages and doubles are dropped", show(arrange(base, [g("A", ["a1", "gone", "a1", "a2"]), g("B", ["b1", "a2"]), g("C", ["c1"])])), "A:a1+a2 B:b1 C:c1");
is("every page is there once", arrange(base, [{ label: "X" }, { label: "Y", items: null }]).flatMap((s) => s.items).sort(), ["a1", "a2", "b1", "c1"]);
is("names", [sidebarError(base), sidebarError([g(" ", [])]), sidebarError([g("A", []), g("a ", [])])], ["", "Every section needs a name.", "Two sections have the same name."]);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
