#!/usr/bin/env node
// Late copies of entries that net control corrected or deleted, and the Review page's decisions (lib/review.js). Env: PB_URL, ECS_ADMIN_PIN
const U = process.env.PB_URL || "http://127.0.0.1:8090", R = (c, id) => `/api/collections/${c}/records${id ? "/" + id : ""}`;
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok || got === undefined ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const call = async (m, p, t, b) => { const r = await fetch(U + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t, "x-ecs-callsign": "TEST0" } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const login = async (b) => (await call("POST", "/api/ecs/login", null, b)).j.token;
const admin = await login({ mode: "admin", pin: process.env.ECS_ADMIN_PIN });
const event = async (pin) => { const ev = (await call("POST", R("events"), admin, { name: `Review ${pin}`, new_pin: pin, status: "Active" })).j; return { id: ev.id, t: await login({ mode: "event", eventId: ev.id, pin }) }; };
const A = await event("71021"), B = await event("71022"), t = A.t;
const st = (await call("POST", R("aide_stations"), t, { event_id: A.id, name: "Casa Blanca" })).j, fr = (await call("POST", R("aide_stations"), t, { event_id: A.id, name: "Freeman" })).j;
await call("POST", "/api/ecs/relay-prefix", t, { eventId: A.id, stationId: st.id, device: "d1" });
const id = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const T0 = Date.now(), ago = (m) => new Date(T0 - m * 60e3).toISOString(), near = (a, m) => Math.abs(Date.parse(String(a).replace(" ", "T")) - Date.parse(ago(m))) < 1500;
const all = async (c, f = "") => (await call("GET", `${R(c)}?perPage=200&filter=${encodeURIComponent(`event_id="${A.id}"${f}`)}`, t)).j.items;
const seen = (bib) => all("participant_status_updates", ` && bib_number="${bib}"`);
const form = (sheet, ...rows) => call("POST", "/api/ecs/relay-form", t, { clientId: id(), eventId: A.id, stationId: st.id, readBy: "TEST1", sheet, rows: rows.map((r) => ({ id: id().slice(0, 15), type: "Seen", ...r, at: ago(r.m) })) });
const bib = (b, m, x) => ({ kind: "bib", bib: b, m, ...x }), req = (item, m, x) => ({ kind: "request", type: "Water", item, m, ...x });
const phone = async (b, m, x) => (await call("POST", "/api/ecs/sighting", t, { clientId: id(), eventId: A.id, at: ago(m), bib: b, type: "Seen", stationId: st.id, held: 60 * 60e3, ...x })).j;
const ask = async (item, m, sheet, x, data) => (await call("POST", "/api/ecs/entry", t, { kind: "request", clientId: id(), eventId: A.id, at: ago(m), device: "d1", sheet, ...x, data: { via: "phone", type: "Water", item, station_name: "Casa Blanca", ...data } })).j;
const list = async (tok = t, q = "") => (await call("GET", `/api/ecs/reviews?eventId=${A.id}${q}`, tok));
const open = async () => (await list()).j.open;
const answer = (r, decision, tok = t) => call("POST", "/api/ecs/review", tok, { id: r.id, decision });
const patch = async (u, v) => call("PATCH", R("participant_status_updates", u.id), t, v);
const runner = async (b) => (await call("POST", R("participants"), t, { event_id: A.id, bib_number: b, runner_name: "Test", status: "Active" })).j;

console.log("--- corrected or deleted by net control, then the phone's copy");
await form("CB-A1", bib("42", 60), bib("50", 58), bib("60", 56), bib("61", 55), req("Ice", 54));
const n24 = await runner("24");
await patch((await seen("42"))[0], { participant_id: n24.id, bib_number: "24" });
check((await phone("42", 60, { sheet: "CB-A1" })).review && !(await seen("42")).length && (await seen("24")).length === 1, "a corrected bib: the wrong one does not come back");
await call("DELETE", R("participant_status_updates", (await seen("50"))[0].id), t);
check((await phone("50", 58, { sheet: "CB-A1" })).review && !(await seen("50")).length, "a deleted entry does not come back");
await patch((await seen("60"))[0], { timestamp: ago(48) });
check((await phone("60", 56, { sheet: "CB-A1" })).review && near((await seen("60"))[0].timestamp, 48), "a corrected time stays");
await patch((await seen("61"))[0], { comment: "with a dog" });
const j61 = await phone("61", 53, { sheet: "CB-A1" }), s61 = await seen("61");
check(j61.joined && s61.length === 1 && near(s61[0].timestamp, 53) && s61[0].comment === "with a dog", "only a comment was changed: joined, nothing to review", [j61, s61]);
await call("DELETE", R("resource_requests", (await all("resource_requests", ' && item="Ice"'))[0].id), t);
check((await ask("Ice, please", 54, "CB-A1")).review && !(await all("resource_requests")).length, "a deleted request does not come back");
let o = await open();
check(o.map((r) => r.reason).join() === "changed,deleted,changed,deleted" && o[0].mine.bib === "24" && o[0].theirs.bib === "42" && o[1].mine.deleted_by === "TEST0" && o[0].station_name === "Casa Blanca" && o[0].sheet === "CB-A1" && /^\d{3}$/.test(o[0].form), "four to review, with both versions and who deleted it", o);
check((await list(t, "&count=1")).j.count === 4, "counted for the sidebar");
check((await list(B.t)).s === 403 && (await answer(o[0], "mine", B.t)).s === 403 && (await answer(o[1], "both")).s === 400 && (await call("POST", R("reviews"), t, { event_id: A.id })).s === 403 && (await call("GET", R("arrivals"), t)).s === 403, "not for another event; written by the server only");
const back = await all("event_logs", ' && batch_at!=""');
check(back.length === 1 && /Here already: 1\. To review: 4\./.test(back[0].content), "the catching-up line counts them", back.map((x) => x.content));

console.log("--- decided");
await answer(o[0], "mine");
check(!(await seen("42")).length && (await seen("24")).length === 1 && (await answer(o[0], "theirs")).j.already === "TEST0" && !(await seen("42")).length, "keep mine; a second answer changes nothing");
await answer(o[1], "theirs");
check((await seen("50")).length === 1 && near((await seen("50"))[0].timestamp, 58), "bring back a deleted bib");
await answer(o[2], "theirs");
const s60 = await seen("60");
check(s60.length === 1 && near(s60[0].timestamp, 56), "use the station's time", s60);
await answer(o[3], "theirs");
const ice = await all("resource_requests");
check(ice.length === 1 && ice[0].item === "Ice, please" && near(ice[0].made_at, 54) && ice[0].relay_code === "CB-A1" && !ice[0].acknowledged, "bring back a deleted request", ice);
const d = (await list()).j;
check(!d.open.length && d.done.length === 4 && d.done.every((r) => r.decided_by === "TEST0") && (await all("event_logs", ' && content~"[Review]"')).length === 4, "nothing left; every decision is kept and in the log", d.done);

console.log("--- the same thing sent again");
const one = id();
await phone("80", 10, { clientId: one, held: 0 });
await call("DELETE", R("participant_status_updates", (await seen("80"))[0].id), t);
check((await phone("80", 10, { clientId: one, held: 0 })).repeated && !(await seen("80")).length, "an entry that was deleted and is sent again stays deleted");
const rq = id(), r1 = await ask("Cups", 1, "", { clientId: rq });
await call("DELETE", R("resource_requests", r1.id), t);
check((await ask("Cups", 1, "", { clientId: rq })).repeated && !(await all("resource_requests", ' && item="Cups"')).length, "a request too");
const lg = id(), say = () => call("POST", "/api/ecs/entry", t, { kind: "log", clientId: lg, eventId: A.id, at: ago(1), data: { content: "Hello" } });
await call("DELETE", R("event_logs", (await say()).j.id), t);
check((await say()).j.repeated && !(await all("event_logs", ' && content="Hello"')).length, "a message too");
check((await phone("80", 9, { held: 0 })).id && (await seen("80")).length === 1 && !(await open()).length, "entered again by a person: a new entry");

console.log("--- times, stations and what was heard wrong");
await form("CB-A2", bib("90", 60), bib("91", 50), bib("43", 45), bib("92", 44));
check((await phone("90", 48, { sheet: "CB-A2" })).review && near((await seen("90"))[0].timestamp, 60), "12 minutes apart: a person decides which time is right");
await patch((await seen("91"))[0], { aide_station_id: fr.id, aide_station_name: "Freeman" });
check((await phone("91", 50, { sheet: "CB-A2" })).review && (await seen("91")).length === 1, "moved to another station by net control");
await patch((await seen("92"))[0], { timestamp: ago(200) });
check((await phone("42", 45, { sheet: "CB-A2" })).id && !(await open()).some((r) => r.reason === "unheard"), "42 on the phone, 43 on the form: 42 is saved, and there is more to come");
check((await phone("92", 44, { sheet: "CB-A2", last: true })).review, "a time that was corrected by hours is recognized");
o = await open();
const wrong = o.find((r) => r.reason === "unheard");
check(o.length === 4 && wrong?.mine.bib === "43" && wrong.theirs.bib === "42" && (await seen("43")).length === 1, "after the last one of the sheet, 43 is to be looked at", o);
await answer(wrong, "theirs");
check(!(await seen("43")).length && !(await all("participants", ' && bib_number="43"')).length && (await seen("42")).length === 1, "heard wrong: 43 is gone, also as a bib");
await answer(o.find((r) => r.mine.bib === "91"), "both");
check((await seen("91")).length === 2, "keep both");
await answer(o.find((r) => r.mine.bib === "90"), "theirs"); await answer(o.find((r) => r.mine.bib === "92"), "mine");
check(near((await seen("90"))[0].timestamp, 48) && near((await seen("92"))[0].timestamp, 200) && !(await open()).length, "each its own answer");

console.log("--- the phone first, then the form");
await phone("70", 30, { sheet: "CB-A3" }); await phone("71", 30, { sheet: "CB-A3" }); await phone("72", 30, { sheet: "CB-A3", last: true });
await call("DELETE", R("participant_status_updates", (await seen("70"))[0].id), t);
await patch((await seen("71"))[0], { participant_id: (await runner("17")).id, bib_number: "17" });
const f3 = (await form("CB-A3", bib("70", 30), bib("71", 30), bib("72", 30), bib("73", 30))).j;
o = await open();
check(f3.review === 3 && o.map((r) => r.reason).join() === "deleted,changed,unheard" && o[2].mine.bib === "73" && (await seen("72")).length === 1 && !(await seen("70")).length && !(await seen("71")).length, "corrected before the form was saved: the same, and the form says how many", [f3, o]);
for (const r of o) await answer(r, "mine");

console.log("--- a message that net control corrected before saving");
const lid = () => id().slice(0, 15), sent = (b, m) => ({ bib: b, type: "Seen", at: ago(m) });
const fm = (await call("POST", "/api/ecs/relay-form", t, { clientId: id(), eventId: A.id, stationId: st.id, readBy: "TEST1", sheet: "CB-A9",
  rows: [{ kind: "bib", id: lid(), at: ago(30), bib: "324", type: "Seen", original: sent("342", 30) }, { kind: "bib", id: lid(), at: ago(20), bib: "343", type: "Seen", original: sent("343", 29) }, { kind: "bib", id: lid(), at: ago(28), bib: "344", type: "Seen" }, { kind: "request", id: lid(), at: ago(27), type: "Food", item: "Rice", original: { type: "Water", item: "Ice", at: ago(27) } }],
  removed: [{ kind: "bib", id: lid(), original: sent("345", 26) }, { kind: "message", id: lid(), original: { at: ago(26) } }] })).j;
check(/^\d+$/.test(fm.code) && fm.summary === "1 request, 3 bibs" && !(await seen("342")).length && !(await seen("345")).length, "saved as corrected, without what was removed", fm);
for (const [b, m] of [["342", 30], ["343", 29], ["344", 28], ["345", 26]]) await phone(b, m, { sheet: "CB-A9" });
const ji = await ask("Ice", 27, "CB-A9", { last: true });
o = await open();
check(o.map((r) => `${r.reason} ${r.theirs.bib}`).join() === "changed 342,changed 343,deleted 345" && !(await seen("342")).length && !(await seen("345")).length && (await seen("344")).length === 1 && near((await seen("343"))[0].timestamp, 20), "the station's own copies: what was corrected or removed goes to Review", o.map((r) => [r.reason, r.theirs.bib, r.mine.bib]));
check(ji.joined && (await all("resource_requests", ' && relay_code="CB-A9"')).length === 1, "the corrected request is recognized", ji);
for (const r of o) await answer(r, "mine");
check((await call("POST", "/api/ecs/relay-form", t, { clientId: id(), eventId: A.id, stationId: st.id, sheet: "CB-A9", again: true, rows: [{ kind: "bib", id: lid(), at: ago(3), bib: "1", type: "Seen", original: { at: "x" } }] })).s === 400, "a broken original is refused");

console.log("--- both are saved: each answer does what its button says");
for (const [sheet, nco, dev, decision] of [["CB-C1", "853", "835", "mine"], ["CB-C2", "854", "845", "both"], ["CB-C3", "855", "856", "theirs"]]) {
  await form(sheet, bib(nco, 14)); await phone(dev, 14, { sheet, last: true });
  const r = (await open()).find((x) => x.sheet === sheet); await answer(r, decision);
  check((await seen(nco)).length === (decision === "theirs" ? 0 : 1) && (await seen(dev)).length === (decision === "mine" ? 0 : 1) && !(await open()).some((x) => x.sheet === sheet), { mine: "keep NCO record: the device's is deleted", both: "keep both records", theirs: "keep device record: net control's is deleted" }[decision], r);
}
await form("CB-C4", bib("857", 13), bib("858", 90)); await phone("857", 13, { sheet: "CB-C4", last: true });
const lone = (await open()).find((x) => x.sheet === "CB-C4");
check(!lone.theirs.bib && (await answer(lone, "both")).s === 400, "nothing like it on the device: there are not two to keep", lone);
await answer(lone, "mine"); check((await seen("858")).length === 1 && (await seen("857")).length === 1, "and keeping it deletes nothing");

console.log("--- both copies, whatever is missing on one of them: never twice");
const msg = (text, m) => ({ kind: "message", content: text, priority: "Routine", m }), logs = async (text) => (await all("event_logs", ` && type="communication" && content~"${text}"`));
const talk = async (text, m, sheet, x) => (await call("POST", "/api/ecs/entry", t, { kind: "log", clientId: id(), eventId: A.id, at: ago(m), sheet, relayed: ago(m - 1), ...x, data: { type: "communication", content: text, from_callsign: "TEST1", to_station: "Net Control" } })).j;
await form("CB-B1", { ...bib("801", 20), type: "Completed" }, bib("802", 19), msg("Road washed out / mile 47", 18), msg("Temp over 100? Sao Jose xhotx", 16), msg("Out of ice", 17), msg("Out of cups", 17));
const bare = { sheet: "CB-B1", stationId: "", held: 1000 };
let n1 = (await open()).length, x1 = await phone("801", 20.2, { ...bare, type: "Completed" }), x2 = await phone("802", 19.3, { ...bare, held: 60 * 60e3 });
check(x1.joined && x2.joined && (await seen("801")).length === 1 && (await seen("802")).length === 1 && (await seen("801"))[0].aide_station_name === "Casa Blanca", "logged without a station, sent for one: the same entry", [x1, x2]);
let y = [await talk("Road washed out | mile 47", 18.4, "CB-B1"), await talk("Out of cups", 17.1, "CB-B1"), await talk("Temp > 100\u00b0 S\u00e3o Jos\u00e9 *hot*", 16.2, "CB-B1"), await talk("Out of ice", 17.1, "CB-B1", { last: true })], w = await logs("washed out");
check(y.every((r) => r.joined) && w.length === 1 && w[0].content === "Road washed out | mile 47" && near(w[0].created_date, 18.4) && w[0].form_code && (await logs("Out of ")).length === 2 && (await logs("Temp ")).map((l) => l.content).join() === "Temp > 100\u00b0 S\u00e3o Jos\u00e9 *hot*", "a message is once in the log, with the station's words and time", [y, w]);
check((await open()).length === n1, "and nothing to review", await open());
await phone("803", 9, { sheet: "CB-B2", stationId: "", held: 1000 }); await talk("Generator is down", 8, "CB-B2");
const line = { ...msg("Generator is down", 8), id: id().slice(0, 15) };
await form("CB-B2", bib("803", 9), line); await form("CB-B2", line);
await call("POST", "/api/ecs/relay-form", t, { clientId: id(), eventId: A.id, stationId: st.id, sheet: "CB-B2", again: true, rows: [{ ...line, at: ago(8) }] });
check((await seen("803")).length === 1 && (await seen("803"))[0].aide_station_name === "Casa Blanca" && (await logs("Generator")).length === 1, "the station was back online first: the same, also when the form is saved again", [await seen("803"), await logs("Generator")]);
await form("CB-B3", msg("Trucks at the gate by noon", 7)); await talk("Water truck is at the gate, trucks leave at noon", 7, "CB-B3");
w = await logs("gate"); check(w.length === 1 && /by noon\n\(As the station sent it: Water truck/.test(w[0].content), "heard differently: one entry, with both", w);
await form("CB-B4", msg("Need a medic", 6)); await talk("All quiet here", 6, "CB-B4");
check((await logs("Need a medic")).length === 1 && (await logs("All quiet")).length === 1, "two different messages stay two");
await Promise.all([1, 2, 3].map(() => call("POST", "/api/ecs/entry", t, { kind: "log", clientId: "a".repeat(32), eventId: A.id, at: ago(5), data: { type: "communication", content: "Sent three times", from_station: "Casa Blanca" } })));
check((await logs("Sent three times")).length === 1, "one message that is sent three times");

console.log("--- requests");
await form("CB-A4", req("Ice", 40), req("Cots", 39, { priority: "Routine" }));
const [cots] = await all("resource_requests", ' && item="Cots"'), [ice2] = await all("resource_requests", ' && relay_code="CB-A4" && item="Ice"');
await call("DELETE", R("resource_requests", cots.id), t);
check((await ask("Cots", 39, "CB-A4", {}, { priority: "Emergency" })).id && (await all("resource_requests", ' && item="Cots"'))[0].priority === "Emergency", "a higher priority than net control saw never waits for a review");
await call("PATCH", R("resource_requests", ice2.id), t, { type: "Food" });
check((await ask("Ice", 40, "CB-A4")).joined && (await all("resource_requests", ' && relay_code="CB-A4" && item="Ice"')).length === 1, "another type was chosen: still the same request");
await ask("Towels", 5, "", { device: "d8" }); await ask("Towels", 4, "", { device: "d9" });
check((await list()).j.doubles.length >= 1, "requests that look the same are on the page too", (await list()).j.doubles);

console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
