import { useState } from "react";
import { useNavigate } from "react-router-dom";
import RichText from "@/components/RichText";
import { db, callFunction } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { Send, Download, ArrowLeft, FileText, CheckCircle } from "lucide-react";
import { createPageUrl } from "@/utils";
import { bulletinPaper } from "@/lib/paperForms";
import { openPrint } from "@/lib/safeHtml";

const PRIORITIES = ["Routine", "Welfare", "Priority", "Emergency"];

const PRIORITY_COLORS = {
  Routine: "border-gray-700",
  Welfare: "border-blue-600",
  Priority: "border-amber-600",
  Emergency: "border-red-600",
};

export default function IssueBulletin() {
  const navigate = useNavigate();
  const { activeEvent, activeEventId } = useEvent();
  const now = new Date();
  const defaultDate = now.toLocaleDateString('en-US', { timeZone: 'America/Phoenix' });
  const defaultTime = now.toLocaleTimeString('en-US', { timeZone: 'America/Phoenix', hour: '2-digit', minute: '2-digit', hour12: false });

  const [form, setForm] = useState({
    to: "All Operators",
    from_name: "",
    subject: "",
    date: defaultDate,
    time: defaultTime,
    message_number: "",
    priority: "Routine",
    message: "",
    approved_by: "",
  });
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null); // { sent, bulletin }

  const set = (key, val) => setForm(f => ({ ...f, [key]: val }));

  const handleIssue = async () => {
    if (!form.subject.trim() || !form.message.trim()) return;
    setSending(true);

    // 1. Save bulletin record
    const bulletin = await db.bulletins.create({
      ...form,
      event_id: activeEventId,
    });

    // 2. Send email via sendICSEmail function (BULLETIN type)
    let sent = 0;
    const emailRes = await callFunction('sendICSEmail', {
      event_id: activeEventId,
      form_type: 'BULLETIN',
      bulletin_id: bulletin.id,
      subject: form.subject,
      message: form.message,
      from_name: form.from_name,
      to: form.to,
      priority: form.priority,
      date: form.date,
      time: form.time,
      message_number: form.message_number,
      approved_by: form.approved_by,
    });
    sent = emailRes.data?.sent || 0;

    // 3. Post to EventLog so it appears in Communications feed
    const logContent = `📋 Bulletin Issued: "${form.subject}"${form.message_number ? ` [#${form.message_number}]` : ''} — issued by ${form.from_name || 'NCO'}
Sent to ${sent} operator(s) via email.`;
    const logEntry = await db.eventLogs.create({
      event_id: activeEventId,
      type: "system_event",
      content: logContent,
      priority: form.priority,
      message_type: "General",
    });

    // 4. Update bulletin with sent count and log id
    await db.bulletins.update(bulletin.id, { sent_count: sent, event_log_id: logEntry.id });

    setResult({ sent, bulletin: { ...bulletin, ...form } });
    setSending(false);
  };

  const downloadPDF = () => { if (result) openPrint(bulletinPaper(activeEvent, result.bulletin)); };

  if (result) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-6">
        <div className="bg-gray-900 border border-gray-700 rounded-2xl max-w-md w-full p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto">
            <CheckCircle className="w-8 h-8 text-emerald-400" />
          </div>
          <div>
            <h2 className="text-white text-xl font-bold">Bulletin Issued</h2>
            <p className="text-gray-400 text-sm mt-1">"{result.bulletin.subject}"</p>
            <p className="text-emerald-400 text-sm mt-2 font-medium">{result.sent} operator email{result.sent !== 1 ? "s" : ""} sent · Logged to Communications</p>
          </div>
          <div className="flex flex-col gap-3">
            <button onClick={downloadPDF}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-sm font-medium transition-all">
              <Download className="w-4 h-4" /> Download / Print ICS 213
            </button>
            <button onClick={() => navigate(createPageUrl("Communications"))}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-gray-950 rounded-lg text-sm font-semibold transition-all">
              <FileText className="w-4 h-4" /> View in Communications Log
            </button>
            <button onClick={() => { setResult(null); setForm(f => ({ ...f, subject: "", message: "", approved_by: "", message_number: "" })); }}
              className="text-xs text-gray-500 hover:text-gray-300 transition-colors">Issue another bulletin</button>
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
          <button onClick={() => navigate(createPageUrl("Communications"))}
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
                <input value={form.message_number} onChange={e => set("message_number", e.target.value)} placeholder="e.g. 001"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500/50" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">6. Priority</label>
                <select value={form.priority} onChange={e => set("priority", e.target.value)}
                  className={`w-full bg-gray-800 border rounded-lg px-3 py-2 text-sm text-white focus:outline-none ${PRIORITY_COLORS[form.priority]}`}>
                  {PRIORITIES.map(p => <option key={p}>{p}</option>)}
                </select>
              </div>
            </div>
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
          <div className="px-5 py-4 border-t border-gray-800 flex items-center justify-between gap-4 bg-gray-900">
            <p className="text-xs text-gray-500">Will email all operators with addresses on file &amp; post to the Communications log.</p>
            <button onClick={handleIssue} disabled={sending || !form.subject.trim() || !form.message.trim()}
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