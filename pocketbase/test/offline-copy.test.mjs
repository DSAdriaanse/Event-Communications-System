#!/usr/bin/env node
// dist/sw.js, which lets ECS open without a connection, lists exactly the files of this build. Run after `npm run build`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../app/dist");
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const sw = fs.readFileSync(path.join(dist, "sw.js"), "utf8"), files = JSON.parse(/FILES = (\[.*?\]);/.exec(sw)?.[1] || "[]");
check(/VERSION = "[0-9a-f]{12}"/.test(sw) && !sw.includes("__FILES__"), "filled in");
check(files[0] === "/" && files.slice(1).every((f) => fs.existsSync(path.join(dist, f))), "every file it stores is there", files);
const used = [...fs.readFileSync(path.join(dist, "index.html"), "utf8").matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
check(used.length > 2 && used.every((f) => files.includes(f)), "everything the start page needs is stored", used.filter((f) => !files.includes(f)));
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
