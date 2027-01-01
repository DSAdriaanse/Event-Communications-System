// Draws the diagrams of MANUAL.md for the manual inside ECS, which works offline and does not load Mermaid for it.
// Run it after changing a diagram: npm install -g @mermaid-js/mermaid-cli, then node docs/diagrams/make.mjs
// A picture is named after its text, so an old one can never be shown with a new text: the build stops instead.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname, md = fs.readFileSync(path.join(here, "../MANUAL.md"), "utf8"), keep = new Set();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "diagrams-")), conf = path.join(tmp, "conf.json");
// plain text in place of HTML in the picture, which not every browser draws in an <img>
fs.writeFileSync(conf, JSON.stringify({ theme: "neutral", htmlLabels: false, flowchart: { htmlLabels: false }, fontFamily: "Arial, Helvetica, sans-serif" }));
for (const [, src] of md.matchAll(/```mermaid\n([\s\S]*?)```/g)) {
  const name = `${createHash("sha256").update(src).digest("hex").slice(0, 12)}.svg`, out = path.join(here, name);
  keep.add(name);
  if (fs.existsSync(out)) continue;
  const input = path.join(tmp, "in.mmd");
  fs.writeFileSync(input, src);
  execFileSync("mmdc", ["-q", "-i", input, "-o", out, "-c", conf, "-b", "white"], { stdio: "inherit" });
  console.log("made", name);
}
for (const f of fs.readdirSync(here)) if (f.endsWith(".svg") && !keep.has(f)) { fs.rmSync(path.join(here, f)); console.log("removed", f); }
