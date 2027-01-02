import { LOG_PRIORITIES } from "@/lib/choices";
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import RichText from "@/components/RichText";
import { db, callFunction } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { useEvent } from "@/components/EventContext";
import { ArrowLeft, CheckCircle, FileText, Mail, Printer, Send } from "lucide-react";
import { useAccess } from "@/lib/mode";
import { bulletinsPaper } from "@/lib/paperForms";
import { openPrint } from "@/lib/safeHtml";
import { newId } from "@/lib/sightings";
import { now as rightNow } from "@/lib/clock";
import { who } from "@/lib/who";

const PRIORITY_COLORS = {
  Routine: "border-gray-700",
  Welfare: "border-blue-600",
  Priority: "border-amber-600",
  Emergency: "border-red-600",
};

/** The number after the highest one, written like the last one: 7 -> 8, 007 -> 008. */
function nextNumber(list) {
  const used = list.map((b) => String(b.message_number || "").trim()).filter((x) => /^\d{1,9}$/.test(x));
  if (!used.length) return list.length ? "" : "1";
  const top = used.reduce((a, b) => (Number(b) > Number(a) ? b : a));
  return String(Number(top) + 1).padStart(top.length, "0");
}

/** Make a record under an id of our own. Is it there already, then an earlier try got through and only its answer was lost. */
async function once(collection, id, data) {
  try { return await collection.create({ id, ...data }); }
  catch (err) {
    const there = err?.status === 400 ? await collection.get(id).catch(() => null) : null;
    if (there) return there;
    throw err;
  }
}
const MAIL_MS = 90 * 1000;
const ids = () => ({ bulletin: newId().slice(0, 20), log: newId().slice(0, 20) });

export default function IssueBulletin() {
  const navigate = useNavigate(), { canEdit } = useAccess(), offline = useOffline();
  const { activeEvent, activeEventId } = useEvent(), tz = activeEvent?.timezone || "America/Phoenix";
  const clock = () => { const now = new Date(); return { date: now.toLocaleDateString("en-US", { timeZone: tz }), time: now.toLocaleTimeString("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) }; };

  const [form, setForm] = useState(() => ({ to: "All Operators", from_name: "", subject: "", ...clock(), message_number: "", priority: "Routine", message: "", approved_by: "" }));
  const [sending, setSending] = useState(false), [error, setError] = useState("");
  const [result, setResult] = useState(null);          // { bulletin, mail: { sent, problem } }
  const [issued, setIssued] = useState([]), typed = useRef(false), mine = useRef(ids());

  // "Replace" on the list: the new one starts with the text of the old one, which is marked when the new one is issued
  const replaces = useSearchParams()[0].get("replaces") || "", [old, setOld] = useState(null), filled = useRef(false);

  const set = (key, val) => setForm(f => ({ ...f, [key]: val }));
  useEffect(() => {
    if (!activeEventId) return;
    let gone = false;
    const load = () => db.bulletins.filter({ event_id: activeEventId }).then((list) => { if (gone) return; setIssued(list); const o = list.find((b) => b.id === replaces && (!b.replaced_by || b.replaced_by === mine.current.bulletin)); if (o && !filled.current) { filled.current = true; setOld(o); setForm((f) => ({ ...f, to: o.to || f.to, subject: o.subject, priority: o.priority || f.priority, message: o.message })); } if (!typed.current) set("message_number", nextNumber(list.filter((b) => b.id !== mine.current.bulletin))); }).catch(() => {});
    load();
    const off = db.bulletins.subscribe(load);
    return () => { gone = true; off(); };
  }, [activeEventId, replaces]);
  const number = form.message_number.trim(), twice = !!number && issued.some((b) => b.id !== mine.current.bulletin && String(b.message_number || "").trim() === number);

  const mail = async (bulletin) => {
    let sent = 0, problem = "";
    try {
      const late = new Promise((_, no) => setTimeout(no, MAIL_MS, new Error("late")));
      const { data } = await Promise.race([late, callFunction("sendICSEmail", { event_id: activeEventId, form_type: "BULLETIN", bulletin_id: bulletin.id, ...form })]);
      sent = data?.sent || 0;
      problem = data?.error || (data?.errors?.length ? `Not delivered to: ${data.errors.map((x) => x.email).filter(Boolean).join(", ")}` : "");
    } catch (err) { problem = err?.response?.data?.error || "No answer from the server, so it is not known whether the e-mail went out."; }
    if (sent) await db.bulletins.update(bulletin.id, { sent_count: sent }, { quiet: true }).catch(() => {});
    return { sent, problem };
  };

  const handleIssue = async () => {
    if (sending || !form.subject.trim() || !form.message.trim()) return;
    setSending(true); setError("");
    try {
      const { bulletin: id, log } = mine.current;
      let bulletin = await once(db.bulletins, id, { ...form, event_id: activeEventId });
      // the text was changed between an interrupted try and this one
      if (Object.keys(form).some((k) => String(bulletin[k] ?? "") !== String(form[k] ?? ""))) bulletin = await db.bulletins.update(id, form);
      await once(db.eventLogs, log, {
        event_id: activeEventId, type: "system_event", priority: form.priority, message_type: "General",
        content: `Bulletin Issued: "${form.subject}"${number ? ` [#${number}]` : ""}${old ? `, in place of ${old.message_number ? `#${old.message_number}` : `"${old.subject}"`}` : ""}, issued by ${form.from_name || "net control"}`,
      });
      if (!bulletin.event_log_id) await db.bulletins.update(id, { event_log_id: log });
      if (old) await db.bulletins.update(old.id, { replaced_by: id, withdrawn_at: rightNow().toISOString(), withdrawn_by: form.from_name.trim() || who().callsign || "Net Control" });
      setResult({ bulletin: { ...bulletin, ...form }, mail: await mail(bulletin) });
    } catch (err) {
      setError(err?.status ? `Not issued. ${err.message}` : "Not finished: the connection was lost. Press Issue Bulletin again when it is back. It will not be issued twice.");
    }
    setSending(false);
  };
  const mailAgain = async () => { setSending(true); const m = await mail(result.bulletin); setResult((r) => ({ ...r, mail: m })); setSending(false); };
  const another = () => { mine.current = ids(); typed.current = false; setOld(null); setResult(null); setForm(f => ({ ...f, ...clock(), subject: "", message: "", approved_by: "", message_number: nextNumber(issued) })); };

  if (!canEdit) return <Navigate to="/Bulletins" replace />;
  if (!activeEventId) return <div className="min-h-screen bg-gray-950 p-6 text-sm text-gray-500">Select an event.</div>;

  if (result) {
    const { sent, problem } = result.mail;
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-6">
        <div data-issued className="bg-gray-900 border border-gray-700 rounded-2xl max-w-md w-full p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto">
            <CheckCircle className="w-8 h-8 text-emerald-400" />
          </div>
          <div>
            <h2 className="text-white text-xl font-bold">Bulletin Issued</h2>
            <p className="text-gray-400 text-sm mt-1 break-words">"{result.bulletin.subject}"</p>
            <p className="text-emerald-400 text-sm mt-2 font-medium">In Bulletins and in the Communications Log</p>
            <p className="text-gray-400 text-sm mt-1">{sent ? `E-mailed to ${sent} ${sent === 1 ? "operator" : "operators"}` : problem ? "Not e-mailed" : "Nobody in this event has an e-mail address"}</p>
            {problem && <p role="alert" className="text-amber-400 text-sm mt-1">{problem}</p>}
          </div>
          <div className="flex flex-col gap-3">
            {problem && !sent && <button onClick={mailAgain} disabled={sending}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-all">
              <Mail className="w-4 h-4" /> {sending ? "Sending..." : "Try the e-mail again"}
            </button>}
            <button onClick={() => openPrint(bulletinsPaper(activeEvent, [result.bulletin]))}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-sm font-medium transition-all">
              <Printer className="w-4 h-4" /> Print ICS 213
            </button>
            <button onClick={() => navigate("/Bulletins")}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-gray-950 rounded-lg text-sm font-semibold transition-all">
              <FileText className="w-4 h-4" /> All bulletins
            </button>
            <button onClick={another} className="text-xs text-gray-500 hover:text-gray-300 transition-colors">Issue another bulletin</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <button aria-label="All bulletins" onClick={() => navigate("/Bulletins")}
            className="p-2 text-gray-500 hover:text-white hover:bg-gray-800 rounded-lg transition-all">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-white text-xl font-bold">Issue General Bulletin</h1>
            <p className="text-gray-500 text-xs">ICS 213 General Message · {activeEvent?.name || "No event selected"}</p>
          </div>
        </div>

        {/* Form */}
        <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
          <div className="bg-gray-800/50 px-5 py-3 border-b border-gray-800">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">ICS 213 — General Message</span>
          </div>
          <div className="px-5 py-5 space-y-4">
            {old && <p data-replaces className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">This one replaces {old.message_number ? `#${old.message_number}, ` : ""}"{old.subject}". Change the text below. Every station has to ACK the new one.</p>}
            {/* Row 1: To / From */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">1. To</label>
                <input value={form.to} onChange={e => set("to", e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">2. From (Callsign / Name)</label>
                <input value={form.from_name} onChange={e => set("from_name", e.target.value)} placeholder="W1ABC / John Smith"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
            </div>
            {/* Row 2: Subject */}
            <div>
              <label className="text-xs text-gray-400 mb-1 block">3. Subject *</label>
              <input value={form.subject} onChange={e => set("subject", e.target.value)} placeholder="Brief subject of this bulletin"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
            </div>
            {/* Row 3: Date / Time / Msg# / Priority */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">4. Date</label>
                <input value={form.date} onChange={e => set("date", e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Time</label>
                <input value={form.time} onChange={e => set("time", e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">5. Msg #</label>
                <input value={form.message_number} onChange={e => { typed.current = true; set("message_number", e.target.value); }} aria-label="Message number" placeholder="e.g. 001"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">6. Priority</label>
                <select value={form.priority} onChange={e => set("priority", e.target.value)}
                  className={`w-full bg-gray-800 border rounded-lg px-3 py-2 text-sm text-white focus:outline-none ${PRIORITY_COLORS[form.priority]}`}>
                  {LOG_PRIORITIES.map(p => <option key={p}>{p}</option>)}
                </select>
              </div>
            </div>
            {twice && <p role="alert" data-twice className="text-sm text-amber-400">There is a bulletin with number {number} already.</p>}
            {/* Message */}
            <div>
              <label className="text-xs text-gray-400 mb-1 block">7. Message *</label>
              <RichText value={form.message} onChange={val => set("message", val)} label="Message" placeholder="Enter the full bulletin message here…" />
            </div>
            {/* Approved by */}
            <div>
              <label className="text-xs text-gray-400 mb-1 block">8. Approved By / Signature</label>
              <input value={form.approved_by} onChange={e => set("approved_by", e.target.value)} placeholder="Net Control callsign or name"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
            </div>
          </div>
          {error && <p role="alert" className="px-5 pb-4 text-sm text-red-400">{error}</p>}
          <div className="px-5 py-4 border-t border-gray-800 flex items-center justify-between gap-4 bg-gray-900">
            <p className="text-xs text-gray-500">{offline ? "No connection. What you typed stays here; issue it when the connection is back." : <>Will email all operators with addresses on file &amp; post to the Communications log.</>}</p>
            <button onClick={handleIssue} disabled={sending || offline || !form.subject.trim() || !form.message.trim()}
              className="flex items-center gap-2 px-6 py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:bg-gray-700 disabled:text-gray-500 text-gray-950 font-semibold rounded-lg text-sm transition-all whitespace-nowrap">
              <Send className="w-4 h-4" />
              {sending ? "Issuing..." : "Issue Bulletin"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
