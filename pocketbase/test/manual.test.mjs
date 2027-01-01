// The links in the manual have to work, and it has to call the pages what ECS calls them.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MODES, NAMES, STANDARD_ACCESS } from "../../app/src/lib/modules.js";
import { slugs } from "../../app/src/lib/manualSlugs.js";

const docs = path.resolve(import.meta.dirname, "../../docs"), md = fs.readFileSync(path.join(docs, "MANUAL.md"), "utf8");
const plain = md.replace(/```[\s\S]*?```/g, ""), slug = slugs();
const headings = [...plain.matchAll(/^(#{1,6}) (.+)$/gm)].map((m) => ({ level: m[1].length, text: m[2], id: slug(m[2]) }));
const ids = new Set(headings.map((h) => h.id));
assert.equal(ids.size, headings.length);

// links
for (const [, to] of plain.matchAll(/\]\(([^)]+)\)/g)) {
  if (to.startsWith("#")) assert(ids.has(to.slice(1)), `no heading for ${to}`);
  else if (!/^https:/.test(to)) assert(fs.existsSync(path.join(docs, to)), `no file ${to}`);
}
// every page has its own part, under the name in the sidebar
for (const name of Object.values(NAMES)) assert(headings.some((h) => h.level === 4 && h.text === name), `the manual has nothing on "${name}"`);
// the table of pages by mode is the one in the code
const word = { off: "Off", read: "Read", modify: "Modify" };
for (const [page, by] of Object.entries(STANDARD_ACCESS)) {
  const row = `| ${NAMES[page]} | ${MODES.map((m) => word[by[m.id]]).join(" | ")} |`;
  assert(plain.includes(row), `not in the manual: ${row}`);
}
assert(!/192\.168|\b10\.\d+\.\d+\.\d+/.test(md), "no private addresses");
console.log(`ok: ${headings.length} headings, ${Object.keys(NAMES).length} pages`);
