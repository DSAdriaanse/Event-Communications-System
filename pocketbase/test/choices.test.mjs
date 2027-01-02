// The choices of the browser (app/src/lib/choices.js) are the ones the database accepts.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import * as c from "../../app/src/lib/choices.js";

const schema = readFileSync(new URL("../pb_migrations/1760000000_ecs_schema.js", import.meta.url), "utf8");
const accepted = (field) => [...schema.matchAll(new RegExp(`sel\\("${field}", (\\[[^\\]]*\\])\\)`, "g"))].map((m) => JSON.parse(m[1]).sort().join());
for (const [field, name] of [["status", "REQUEST_STATUSES"], ["status", "ASSIGNMENT_STATUSES"], ["status", "PARTICIPANT_STATUSES"], ["status", "EVENT_STATUSES"],
  ["priority", "REQUEST_PRIORITIES"], ["priority", "LOG_PRIORITIES"], ["position_source", "POSITION_SOURCES"]])
  assert.ok(accepted(field).includes([...c[name]].sort().join()), `${name} is not what the database accepts as ${field}`);
console.log("choices: ok");
