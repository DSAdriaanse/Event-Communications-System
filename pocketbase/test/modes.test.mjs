// Who sees and changes which page (app/src/lib/modules.js). Run: node pocketbase/test/modes.test.mjs
import assert from "node:assert/strict";
import { accessOf, accessTable, ENTRY_ONLY, isModuleEnabled, modeFor, MODES, MODULES, STANDARD_ACCESS, storeTable } from "../../app/src/lib/modules.js";
import { readFileSync } from "node:fs";

const row = (page, event = {}) => MODES.map((m) => accessOf(event, page, m.id)).join(" ");
// nav.js itself needs the icons of the app, which are not installed where this runs
const nav = [...readFileSync(new URL("../../app/src/lib/nav.js", import.meta.url), "utf8").matchAll(/^ {2}section\(([^)]*)\)/gm)].map((m) => JSON.parse(`[${m[1]}]`));
assert.equal(nav.length, 4);
assert.deepEqual(nav.slice(0, 3).flatMap(([, , ...pages]) => pages).sort(), MODULES.map((m) => m.page).sort(), "every page of the event sections is in the table");
assert.equal(row("VolunteerMobile"), "modify modify modify"); assert.equal(row("PaperForms"), "modify read off"); assert.equal(row("BulkEntry"), "modify off off"); assert.equal(row("Discussion"), "modify read read"); assert.equal(row("Bulletins"), "modify read read"); assert.equal(row("Races"), "modify read off");
assert.ok(ENTRY_ONLY.every((p) => MODES.every((m) => STANDARD_ACCESS[p][m.id] !== "read")), "pages that are only for entering are never read only");
assert.equal(accessOf({ disabled_modules: ["Discussion"] }, "Discussion", ""), "modify", "an admin has everything");
// an event from before there were modes
const old = { disabled_modules: ["ConOps"] };
assert.equal(row("ConOps", old), "off off off"); assert.equal(row("Discussion", old), "modify read read"); assert.ok(!isModuleEnabled(old, "ConOps")); assert.ok(isModuleEnabled(old, "BulkEntry"), "on for one mode is on");
// changed by an admin
const t = accessTable({}); t.Discussion = { nco: "modify", operator: "modify", crew: "off" }; t.Races = { nco: "off", operator: "off", crew: "off" };
const kept = storeTable(t);
assert.deepEqual(kept.disabled_modules, ["Races"]); assert.equal(row("Discussion", kept), "modify modify off"); assert.equal(row("Races", kept), "off off off");
assert.deepEqual(storeTable(accessTable({})), { module_access: null, disabled_modules: [] }, "the standard table is not stored");
assert.equal(row("Discussion", { module_access: { Discussion: { nco: "nonsense" }, Gone: { nco: "read" } } }), "modify read read", "what is not known is the standard");
assert.equal(row("ConOps", { ...storeTable({ ...accessTable(old), ConOps: STANDARD_ACCESS.ConOps }) }), "modify read off", "switched on again");
// where to go from a page that this mode does not have
assert.equal(modeFor({}, "BulkEntry", "open"), "nco"); assert.equal(modeFor(kept, "Races", "open"), "");
const ro = accessTable({}); ro.Discussion = { nco: "read", operator: "read", crew: "off" };
assert.equal(modeFor(storeTable(ro), "Discussion", "open"), "nco"); assert.equal(modeFor(storeTable(ro), "Discussion", "modify"), "");
assert.equal(accessOf({}, "Configuration", "crew"), "modify"); assert.equal(accessOf({}, "Events", "crew"), "off");
console.log("modes: ALL PASSED");
