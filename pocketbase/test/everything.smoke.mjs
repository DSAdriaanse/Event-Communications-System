// The report with everything: that nothing readable is missing, and nothing unreadable is in it. See README for the environment.
import { createRequire } from "node:module";
import { call, fullEvent, sessions } from "./full-event.mjs";
let bad = 0; const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : " " + JSON.stringify(got)?.slice(0, 900)}`); if (!ok) bad++; };
const { NOT_PRINTED } = createRequire(import.meta.url)("../pb_hooks/lib/everything.js");
const S = await sessions(), { admin, su } = S, { ev } = await fullEvent(S);
const r = await call("GET", `/api/ecs/everything?eventId=${ev.id}`, admin); check(r.s === 200 && r.x.startsWith("<!DOCTYPE"), "the report", r.x.slice(0, 500));
const plain = r.x.replace(/<style>.*?<\/style>/gs, "").replace(/<[^>]*>/g, "\n").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const cols = (await call("GET", "/api/collections?perPage=200", su)).j.items, events = cols.find((c) => c.name === "events");
const clock = (v) => { const d = new Date(new Date(v).getTime() - 7 * 3600e3); return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCDate()} ${d.toISOString().slice(11, 16)}`; };
const pace = (m) => { const s = Math.round(3600 / m); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} per mile`; };
// what is printed in other words
const WORDS = { "events.tracking": "In and out of each station", "events.nco_needs_ack": "Need an acknowledgement", "events.timezone": "America/Phoenix (MST)", "events.discussion": "Briefing text", "events.conops_comms": "Radio plan text", "bulletins.message": "Bulletin text", "aide_stations.position_source": "Manual TEST-9", "operators.position_source": "Manual TEST101-7", "operators.default_mode": "Station Operator", "nco_tasks.times": "07:00, 19:00", "races.pace_source": "each bib's own pace", "resource_requests.acknowledged": "Acknowledged by", "event_logs.acknowledged": "Acknowledged by", "event_logs.type": "Radio", "participants.missed_gates": "Arrived after closing at", "participants.odd_flag": null, "participant_status_updates.flag": null, "participant_status_updates.via": null, "resource_requests.via": null,
  "event_overlays.geojson": "Overlook", "event_documents.file": "permit.bin", "changes.collection": "Request changed", "changes.action": "Request changed", "changes.before": "status: Pending", "changes.after": "fulfilled by: TEST100", "relay_forms.have": "The station had update", "arrivals.kind": "Bib entry, by radio", "arrivals.via": "Bib entry, by radio", "arrivals.data": "entry", "reviews.kind": "a bib entry", "reviews.reason": "more than 5 minutes apart", "reviews.mine": "bib: 11", "reviews.theirs": "bib: 11", "reviews.decision": "NCO record kept", "station_updates.base": "1, everything", "station_updates.lines": "Update text", "station_links.people": "TEST101", "participants.clock_mile": "Counted from", "participants.status": "DNF", "participant_status_updates.check_status": "Check: " };
const PACES = ["baseline_mph", "fast_mph", "gate_mph", "finish_mph", "pace_mph"];
let fields = 0;
for (const c of cols.filter((x) => x.name === "events" || x.fields.some((f) => f.name === "event_id" && f.type === "relation" && f.collectionId === events.id))) {
  const rows = c.name === "events" ? [(await call("GET", `/api/collections/events/records/${ev.id}`, su)).j] : (await call("GET", `/api/collections/${c.name}/records?perPage=200&filter=${encodeURIComponent(`event_id="${ev.id}"`)}`, su)).j.items;
  const missing = c.fields.map((f) => f.name).filter((f) => !(f in (NOT_PRINTED[c.name] || {}))).filter((f) => {
    fields++;
    const key = `${c.name}.${f}`;
    if (key in WORDS) return WORDS[key] !== null && !plain.includes(WORDS[key]);
    const values = rows.map((x) => x[f]).filter((x) => x && !(Array.isArray(x) && !x.length));
    if (!values.length) return !["frequencies.notes", "event_logs.task_label", "event_logs.received_at", "event_logs.form_code", "resource_requests.form_code", "event_documents.file_url", "participants.in_since", "participants.check_until", "participant_status_updates.check_until", "participant_status_updates.form_code", "relay_forms.missing"].includes(key);
    return !values.some((v) => { const say = PACES.includes(f) ? pace(v) : typeof v === "string" && /^\d{4}-\d\d-\d\d[T ].*Z$/.test(v) ? clock(v) : Array.isArray(v) ? v.join(", ") : String(v);
      return plain.includes(say) || plain.includes(say.replace(/^(\w+ \d+) /, `$1, ${new Date(new Date(v).getTime() - 7 * 3600e3).getUTCFullYear()} `)); });
  });
  check(!missing.length, `${c.name}: every field is printed, or in NOT_PRINTED with the reason`, missing);
}
console.log(`${fields} fields`);
const ids = (await call("GET", `/api/ecs/export?eventId=${ev.id}`, admin)).j, all = [ev.id];
for (const c of ids.collections) (await call("GET", `/api/ecs/export?eventId=${ev.id}&collection=${c}`, admin)).j.rows.forEach((x) => all.push(x.id, x.client_id, x.device));
check(!all.filter(Boolean).some((id) => plain.includes(id)), "no ids", all.filter(Boolean).filter((id) => plain.includes(id)));
check(!/undefined|null|NaN|\[object|7391/.test(plain), "no gaps, and not the PIN", plain.match(/.{60}(undefined|null|NaN|\[object|7391).{20}/s)?.[0]);
check(r.x.includes("Road &lt;closed&gt; at mile 4") && /default-src 'none'/.test(r.h.get("content-security-policy")), "typed text stays text");
const other = (await call("POST", "/api/collections/events/records", admin, { name: "Empty one", new_pin: "7392" })).j, t = (await call("POST", "/api/ecs/login", null, { mode: "event", eventId: other.id, pin: "7392" })).j.token;
check((await call("GET", `/api/ecs/everything?eventId=${other.id}`, t)).s === 200 && (await call("GET", `/api/ecs/everything?eventId=${ev.id}`, t)).s === 403 && (await call("GET", `/api/ecs/everything?eventId=${ev.id}`)).s === 401, "an empty event works; not another event's, not without a sign-in");
for (const x of [ev.id, other.id]) await call("DELETE", `/api/collections/events/records/${x}`, admin);
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
