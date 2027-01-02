import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { db, alertSettings } from "@/api/ecs";
import { holds } from "@/lib/notifyRoles";
import { useList } from "@/lib/site";

// Who is e-mailed and texted about what, per event (server: lib/alerts.js). Saved with the event's own Save button.

const input = "w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-cyan-500";
const STATE = { sent: "text-emerald-400", failed: "text-red-400", late: "text-amber-400", waiting: "text-gray-400", sending: "text-gray-400" };

export default function AlertSettings({ eventId, value, onChange }) {
  const [server, setServer] = useState(null);
  const [ops, setOps] = useState([]);
  const [shifts, setShifts] = useState([]);
  const roles = useList("role");
  const [error, setError] = useState("");
  useEffect(() => {
    alertSettings(eventId).then(setServer).catch((e) => setError(e.message));
    db.operators.filter({ event_id: eventId }, "callsign").then(setOps).catch(() => {});
    db.assignments.filter({ event_id: eventId }).then(setShifts).catch(() => {});
  }, [eventId]);
  if (!server) return error ? <p className="text-xs text-red-400">Notifications: {error}</p> : null;

  const lists = value?.lists || {}, text = value?.text || {};
  const rule = (k) => ({ all: lists[k.id]?.all ?? k.all, roles: lists[k.id]?.roles || {}, who: lists[k.id]?.who || {} });
  // the address the lists are set up from, for {link} on a server without a public one
  const change = (v) => onChange({ ...v, site: window.location.origin });
  const setRule = (k, v) => change({ ...value, lists: { ...lists, [k.id]: { ...rule(k), ...v } } });
  const setText = (k, field, v) => change({ ...value, text: { ...text, [k.id]: { ...text[k.id], [field]: v } } });

  return (
    <div className="border-t border-gray-800 pt-4 space-y-3" data-alerts>
      <h3 className="text-sm font-semibold text-white flex items-center gap-2"><Bell className="w-4 h-4 text-cyan-400" />Notifications</h3>
      {server.kinds.map((k) => {
        const r = rule(k), chosen = ops.filter((o) => r.who[o.id] !== undefined), others = ops.filter((o) => r.who[o.id] === undefined);
        const toggled = (how, letter, on) => ["e", "t"].filter((x) => (x === letter ? on : how.includes(x))).join("");
        const tick = (o, letter, on) => setRule(k, { who: { ...r.who, [o.id]: toggled(r.who[o.id], letter, on) } });
        const moreRoles = roles.filter((name) => r.roles[name] === undefined);
        return (
          <div key={k.id} data-kind={k.id} className="border border-gray-800 rounded-lg p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-sm text-gray-200">{k.title}</p><p className="text-xs text-gray-500">{k.about}</p></div>
              <select aria-label={`${k.title}: who`} value={r.all ? "all" : "some"} onChange={(e) => setRule(k, { all: e.target.value === "all" })} className={`${input} w-auto`}>
                <option value="all">Everyone, by e-mail</option>
                <option value="some">Only these roles and people</option>
              </select>
            </div>
            {!r.all && (
              <div className="space-y-1">
                {Object.entries(r.roles).map(([name, how]) => {
                  const has = ops.filter((o) => holds(o, name, shifts));
                  return (
                    <div key={name} data-role={name} className="flex flex-wrap items-center gap-3 text-sm text-gray-300">
                      <span className="flex-1 min-w-[8rem]">{name} <span className={has.length ? "text-gray-500" : "text-amber-400"} title={has.map((o) => o.callsign).join(", ")}>role, {has.length === 0 ? "nobody has it" : has.length === 1 ? has[0].callsign : `${has.length} people`}</span></span>
                      {[["e", "Email"], ...(k.noText ? [] : [["t", "Text"]])].map(([letter, label]) => (
                        <label key={letter} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={how.includes(letter)} onChange={(e) => setRule(k, { roles: { ...r.roles, [name]: toggled(how, letter, e.target.checked) } })} />{label}</label>
                      ))}
                      <button type="button" aria-label={`Take the role ${name} off`} onClick={() => { const { [name]: _, ...rest } = r.roles; setRule(k, { roles: rest }); }} className="text-gray-600 hover:text-red-400"><X className="w-4 h-4" /></button>
                    </div>
                  );
                })}
                {chosen.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center gap-3 text-sm text-gray-300">
                    <span className="flex-1 min-w-[8rem]">{o.callsign} <span className="text-gray-500">{o.full_name}</span></span>
                    {[["e", "Email", o.email], ...(k.noText ? [] : [["t", "Text", o.phone]])].map(([letter, label, has]) => (
                      <label key={letter} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.who[o.id].includes(letter)} onChange={(e) => tick(o, letter, e.target.checked)} />{label}{!has && r.who[o.id].includes(letter) && <span className="text-amber-400">(none on file)</span>}</label>
                    ))}
                    <button type="button" aria-label={`Take ${o.callsign} off`} onClick={() => { const { [o.id]: _, ...who } = r.who; setRule(k, { who }); }} className="text-gray-600 hover:text-red-400"><X className="w-4 h-4" /></button>
                  </div>
                ))}
                {!chosen.length && !Object.keys(r.roles).length && <p className="text-xs text-gray-500">Nobody yet.</p>}
                <select aria-label={`${k.title}: add a role`} value="" onChange={(e) => e.target.value && setRule(k, { roles: { ...r.roles, [e.target.value]: "e" } })} className={`${input} text-gray-400`}>
                  <option value="">Add a role…</option>
                  {moreRoles.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <select aria-label={`${k.title}: add a person`} value="" onChange={(e) => e.target.value && setRule(k, { who: { ...r.who, [e.target.value]: "e" } })} className={`${input} text-gray-400`}>
                  <option value="">{ops.length ? "Add a person…" : "Add people under Personnel first"}</option>
                  {others.map((o) => <option key={o.id} value={o.id}>{o.callsign} {o.full_name}</option>)}
                </select>
              </div>
            )}
            <details>
              <summary className="text-xs text-cyan-400 cursor-pointer">Wording</summary>
              <div className="mt-2 space-y-2">
                <input aria-label={`${k.title}: subject`} value={text[k.id]?.subject ?? ""} onChange={(e) => setText(k, "subject", e.target.value)} placeholder={k.subject} className={input} />
                <textarea aria-label={`${k.title}: text`} rows={5} value={text[k.id]?.body ?? ""} onChange={(e) => setText(k, "body", e.target.value)} placeholder={k.body} className={input} />
                <p className="text-xs text-gray-500">Empty: the grey wording. <code>{"{message}"}</code> is the whole {k.id === "bulletin" ? "bulletin" : k.id === "reports" ? "form" : "entry"}. Also {"{link}"} opens it in ECS (left out of Textbelt texts). There are also {"{event} {type} {priority} {station} {from} {to} {time}"}{k.id === "bulletin" ? " {subject} {number}" : ""}.</p>
              </div>
            </details>
          </div>
        );
      })}
      {server.recent.length > 0 && (
        <details>
          <summary className="text-xs text-cyan-400 cursor-pointer">Recent ({server.recent.length})</summary>
          <ul className="mt-2 space-y-1 text-xs text-gray-400">
            {server.recent.map((x, i) => <li key={i}><span className={STATE[x.status]}>{x.status}</span> {new Date(x.at).toLocaleString()} · {x.channel === "sms" ? "text" : "e-mail"} to {x.name} · {x.subject}{x.error && ` · ${x.error}`}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
