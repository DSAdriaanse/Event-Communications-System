import { useEffect, useState } from "react";
import { Mail, Save, Send, Trash2 } from "lucide-react";
import { notifySettings, saveNotifySettings, sendTestMessage } from "@/api/ecs";

// Admins only. The server says which services there are and what each needs (lib/notify.js), so a new one shows up here by itself.

const input = "w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-cyan-500";
const btn = "px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 flex items-center gap-2";
const CHANNELS = [["email", "Email"], ["sms", "Text messages"]];

export default function NotificationSettings() {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [keys, setKeys] = useState({});          // what was typed into the key fields
  const [to, setTo] = useState({ email: "", sms: "" });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const show = (v) => { setSaved(v); setForm({ email: v.email, sms: v.sms }); setKeys({}); };
  useEffect(() => { notifySettings().then(show).catch((e) => setMsg({ ok: false, text: e.message })); }, []);
  if (!form) return msg ? <p className="text-sm text-red-400">{msg.text}</p> : null;

  const run = async (job, done) => {
    setBusy(true); setMsg(null);
    try { const said = await job(); setMsg({ ok: true, text: typeof done === "function" ? done(said) : done }); } catch (e) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  };
  const save = (services = keys, done = "Saved.") => run(async () => show(await saveNotifySettings({ ...form, services })), done);
  const set = (channel, field, value) => setForm((f) => ({ ...f, [channel]: { ...f[channel], [field]: value } }));
  const changed = Object.values(keys).some((s) => Object.values(s).some((v) => v.trim()))
    || CHANNELS.some(([c]) => Object.keys(form[c]).some((k) => form[c][k] !== saved[c][k]));
  const used = saved.services.filter((s) => s.fields.length);

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2"><Mail className="w-4 h-4 text-cyan-400" /><h2 className="text-sm font-semibold text-white">E-mail and text messages</h2></div>

      {used.map((s) => s.fields.map((f) => (
        <div key={s.id + f.name} className="max-w-2xl">
          <label className="block text-xs text-gray-400 mb-1">{s.title} {f.label} {f.set ? <span className="text-emerald-400">(set, ends in {f.hint})</span> : <span className="text-gray-600">(not set)</span>}</label>
          <div className="flex gap-2">
            <input type={f.secret ? "password" : "text"} autoComplete="off" value={keys[s.id]?.[f.name] || ""} aria-label={`${s.title} ${f.label}`}
              onChange={(e) => setKeys((k) => ({ ...k, [s.id]: { ...k[s.id], [f.name]: e.target.value } }))}
              placeholder={f.set ? "Enter a new one to replace it" : ""} className={`${input} max-w-md`} />
            {f.set && <button onClick={() => { if (confirm(`Remove the ${s.title} ${f.label}?`)) save({ [s.id]: { [f.name]: "" } }, "Removed."); }} disabled={busy} className={`${btn} bg-gray-800 hover:bg-gray-700 text-red-400`}><Trash2 className="w-4 h-4" />Remove</button>}
          </div>
        </div>
      )))}

      <div className="grid md:grid-cols-2 gap-6">
        {CHANNELS.map(([channel, title]) => (
          <div key={channel} className="space-y-3" data-channel={channel}>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{title} sent by</label>
              <select value={form[channel].service} onChange={(e) => set(channel, "service", e.target.value)} className={input} aria-label={`${title} sent by`}>
                <option value="off">Off</option>
                {saved.services.filter((s) => s.channels.includes(channel)).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </div>
            {channel === "email" ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-gray-400">From name<input value={form.email.fromName} onChange={(e) => set("email", "fromName", e.target.value)} placeholder={saved.from.name} className={`${input} mt-1`} /></label>
                <label className="text-xs text-gray-400">From address<input value={form.email.fromAddress} onChange={(e) => set("email", "fromAddress", e.target.value)} placeholder={saved.from.address} className={`${input} mt-1`} /></label>
              </div>
            ) : !saved.services.find((s) => s.id === form.sms.service)?.noSender && (
              <label className="block text-xs text-gray-400">From (your registered number, or a short name)<input value={form.sms.sender} onChange={(e) => set("sms", "sender", e.target.value)} className={`${input} mt-1`} /></label>
            )}
            {form[channel].service !== "off" && saved[channel].service === form[channel].service && saved.problems[channel] && <p className="text-xs text-amber-400">{saved.problems[channel]}</p>}
            <div className="flex gap-2">
              <input value={to[channel]} onChange={(e) => setTo((t) => ({ ...t, [channel]: e.target.value }))} placeholder={channel === "email" ? "you@example.org" : "520 555 0100"} aria-label={`Test ${title} to`} className={input} />
              <button onClick={() => run(() => sendTestMessage(channel, to[channel]), (r) => `Test sent to ${to[channel]}. Look whether it arrives.${r.left === undefined ? "" : ` Texts left: ${r.left}.`}`)} disabled={busy || changed || !to[channel].trim() || saved[channel].service === "off"}
                title={changed ? "Save first" : ""} className={`${btn} bg-gray-800 hover:bg-gray-700 text-white whitespace-nowrap`}><Send className="w-4 h-4" />Send test</button>
            </div>
          </div>
        ))}
      </div>

      <button onClick={() => save()} disabled={busy || !changed} className={`${btn} bg-cyan-500 hover:bg-cyan-400 text-gray-950`}><Save className="w-4 h-4" />Save</button>
      {msg && <p role="status" className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
    </div>
  );
}
