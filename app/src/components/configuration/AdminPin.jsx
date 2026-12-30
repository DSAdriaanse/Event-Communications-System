import { useState } from "react";
import { Save } from "lucide-react";
import { db } from "@/api/ecs";

/** Change the PIN that opens everything. The server ends every admin session when it changes. */
export default function AdminPin() {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const bad = pin.trim().length < 4 ? "At least 4 characters." : pin !== again ? "The two are not the same." : "";
  const save = async () => {
    if (!confirm("Change the admin PIN? Every admin, you too, has to sign in again with the new one.")) return;
    setBusy(true); setMsg("");
    try {
      const rec = (await db.appConfig.filter({ key: "admin_pin" }))[0];
      if (rec) await db.appConfig.update(rec.id, { value: pin.trim() }); else await db.appConfig.create({ key: "admin_pin", value: pin.trim() });
      setPin(""); setAgain(""); setMsg("Changed. Sign in with the new PIN.");
    } catch (e) { setMsg(e?.response?.message || "Not saved. Check the connection."); }
    setBusy(false);
  };
  const input = (label, v, set) => <input type="password" autoComplete="new-password" aria-label={label} placeholder={label} value={v} onChange={(e) => { set(e.target.value); setMsg(""); }} className="w-48 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />;
  return (
    <section data-config="pin" className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
      <div><h2 className="text-sm font-semibold text-white">Admin PIN</h2><p className="text-xs text-gray-500 mt-1">Opens everything in every event. A longer one is harder to guess.</p></div>
      <div className="flex flex-wrap items-center gap-3">
        {input("New admin PIN", pin, setPin)}{input("New admin PIN again", again, setAgain)}
        <button onClick={save} disabled={busy || !!bad} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950"><Save className="w-4 h-4" /> Change PIN</button>
        {(msg || (pin && bad)) && <span role="status" className="text-xs text-amber-400">{msg || bad}</span>}
      </div>
    </section>
  );
}
