// The ICS forms that the server makes for report links and mail. See README for the environment.
const B = process.env.PB_URL, rec = (c, id = "") => `/api/collections/${c}/records${id && "/" + id}`;
let bad = 0; const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : " " + JSON.stringify(got)?.slice(0, 600)}`); if (!ok) bad++; };
const call = async (m, p, t, b) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: t } : {}) }, body: b ? JSON.stringify(b) : undefined }); const x = await r.text(); let j = null; try { j = JSON.parse(x); } catch { /* html */ } return { s: r.status, j, x, h: r.headers }; };
const admin = (await call("POST", "/api/ecs/login", null, { mode: "admin", pin: process.env.ECS_ADMIN_PIN })).j.token;
const add = async (c, b) => { const r = await call("POST", rec(c), admin, b); if (r.s !== 200) throw new Error(`${c}: ${r.x}`); return r.j; };
const ev = await add("events", { name: "ICS <b>test</b>", new_pin: "5577", timezone: "America/Denver", start_datetime: "2027-07-01T12:00:00Z", discussion: "<p>Storm <i>at noon</i></p>" }), E = { event_id: ev.id };
const f = await add("frequencies", { ...E, name: "Primary Net", frequency_mhz: 462.675 }), st = await add("aide_stations", { ...E, name: "Gap", station_id: "AS-1", primary_frequency_id: f.id });
await add("operators", { ...E, callsign: "TEST101", full_name: "Sam <script>alert(1)</script>" }); await add("assignments", { ...E, operator_callsign: "TEST101", station_id: st.id, station_name: "Gap", role: "Station Operator", start_time: "2027-07-01T13:30:00Z" });
await add("resource_requests", { ...E, type: "Water", item: "Water boxes", status: "Pending", station_name: "Gap" }); await add("event_logs", { ...E, type: "communication", content: "Runner is on the way", from_callsign: "TEST101", to_station: "Net Control", priority: "Routine" });
await add("bulletins", { ...E, subject: "Storm <b>watch</b>", message: "<p>Wind <i>and rain</i></p>", from_name: "TEST100", priority: "Priority" });
const key = (await call("GET", `/api/ecs/report-key?eventId=${ev.id}`, admin)).j.key;
for (const [i, name, ...words] of [[1, "ICS 201 Incident Briefing", "<i>at noon</i>", "Gap", "Water boxes"], [2, "ICS 204 Assignment List", "TEST101", "Jul 1 07:30"], [3, "ICS 205A Communications List", "462.6750"], [4, "ICS 213 General Message", "Storm &lt;b&gt;watch", "Wind <i>and rain</i>"], [5, "ICS 309 Communications Log", "Runner is on the way"], [6, "ICS 213RR Resource Requests", "Water boxes"]]) {
  const r = await call("GET", `/api/functions/generatePrintableReport?eventId=${ev.id}&reportType=${i}&key=${key}`);
  check(r.s === 200 && r.x.includes(`<h1>${name}</h1>`) && words.every((w) => r.x.includes(w)) && r.x.includes("Jul 1, 2027 06:00") && /As of \(M[SD]T\)/.test(r.x), name, r.x.slice(r.x.indexOf("<body>")));
  check(!/<script|ICS <b>test/.test(r.x) && !/undefined|NaN/.test(r.x) && /default-src 'none'/.test(r.h.get("content-security-policy")), `${name}: typed text stays text`);
}
let r = await call("POST", "/api/functions/sendICSEmail", admin, { event_id: ev.id, form_type: "BULLETIN", subject: "x", message: "y" }); check(r.s === 200 && r.j.sent === 0, "a bulletin", r.x);
r = await call("POST", "/api/functions/sendICSEmail", admin, { event_id: ev.id, form_type: "ICS309" }); check(r.s === 400, "only 201, 204 and 205A are mailed", r.x);
r = await call("POST", "/api/functions/sendICSEmail", admin, { event_id: ev.id, form_type: "ICS201" }); check(r.s === 200 && r.j.sent === 0, "nobody with an address: nothing sent", r.x);
await call("DELETE", rec("events", ev.id), admin);
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
