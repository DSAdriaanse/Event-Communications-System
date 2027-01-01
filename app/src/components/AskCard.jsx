import { useState } from "react";

const later = {};          // what was put off on this page, until when

/** A question to net control, over every page, that stays until it is answered. "Later" hides it for some minutes; id: also on the next page. */
export default function AskCard({ id, title, minutes, laterText, tone = "amber", children, action }) {
  const [, again] = useState(0);
  if ((later[id] || 0) > Date.now()) return null;
  const put = () => { later[id] = Date.now() + minutes * 60000; again((n) => n + 1); setTimeout(() => again((n) => n + 1), minutes * 60000 + 100); };
  return <div role="alertdialog" aria-label={title} data-ask-card={id} className={`fixed top-24 left-1/2 -translate-x-1/2 z-[9999] w-[94vw] max-w-lg p-4 space-y-3 rounded-xl border-2 shadow-2xl bg-gray-900 text-sm text-gray-300 print:hidden ${tone === "amber" ? "border-amber-500" : "border-emerald-500"}`}>
    <p className={`text-base font-bold ${tone === "amber" ? "text-amber-400" : "text-emerald-400"}`}>{title}</p>
    {children}
    <div className="flex flex-wrap justify-end gap-3"><button type="button" onClick={put} className="px-4 py-2 rounded-lg font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200">{laterText}</button>{action}</div>
  </div>;
}
/** Ask again at once next time: what the question was about is over. */
export const forgetLater = (id) => { delete later[id]; };
