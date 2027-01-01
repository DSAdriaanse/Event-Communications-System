import { FLAG_TEXT, typeLabel } from "@/lib/sightings";
import { formatEventTime } from "@/lib/eventTime";
import { useOutbox } from "@/lib/outbox";

/** What happened to the last entry, with anything that looks wrong about it. */
export default function SightingResult({ entry, tz, onUndone }) {
  const { result: r, error, undo, accept } = entry;
  const { entries } = useOutbox();
  if (error) return <div role="alert" className="px-4 py-3 rounded-xl bg-red-500/15 border border-red-500/30 text-sm font-semibold text-red-400">{error}</div>;
  if (!r) return null;
  if (r.undone) return <div className="px-4 py-2.5 rounded-xl bg-gray-800 border border-gray-700 text-sm text-gray-400">Bib {r.bib}: entry removed.</div>;
  // sent later: the full answer went by unseen, so only say that it arrived. If the server refused it, the list above says so.
  if (r.waiting && !entries.some((e) => e.clientId === r.clientId)) return <div data-sighting className="px-4 py-2.5 rounded-xl border text-sm font-semibold bg-emerald-500/10 border-emerald-500/30 text-emerald-400">✓ Bib <span className="font-mono">{r.bib}</span> → {typeLabel(r.type)} {formatEventTime(r.timestamp, tz, false)}, sent</div>;
  if (r.waiting && entries.find((e) => e.clientId === r.clientId).refused) return null;
  if (r.waiting) return (
    <div data-sighting className="px-4 py-2.5 rounded-xl border text-sm bg-amber-500/10 border-amber-500/30 text-amber-400 flex items-center justify-between gap-3">
      <span><b>Bib <span className="font-mono">{r.bib}</span> → {typeLabel(r.type)} {formatEventTime(r.timestamp, tz, false)}</b><span className="block text-xs">Saved on this phone, not sent yet.</span></span>
      <button type="button" onClick={async () => { if (await undo()) onUndone?.(); }} className="px-2 py-1 text-xs text-gray-400 hover:text-white underline">Undo</button>
    </div>
  );
  const ended = ["DNF", "DNS", "Withdrawn", "Completed"].includes(r.status) && r.status !== r.type;
  const warnings = [FLAG_TEXT[r.flag], ended && `Bib ${r.bib} is already marked ${typeLabel(r.status)}. Wrong bib?`].filter(Boolean);
  return (
    <div data-sighting className={`px-4 py-2.5 rounded-xl border text-sm ${warnings.length ? "bg-amber-500/10 border-amber-500/30" : "bg-emerald-500/10 border-emerald-500/30"}`}>
      <div className="flex items-center justify-between gap-3">
        <span className={`font-semibold ${warnings.length ? "text-amber-400" : "text-emerald-400"}`}>
          ✓ Bib <span className="font-mono">{r.bib}</span>{r.name && r.name !== "Unknown" ? ` · ${r.name}` : ""} → {typeLabel(r.type)} {formatEventTime(r.timestamp, tz, false)}
        </span>
        <button type="button" onClick={async () => { if (await undo()) onUndone?.(); }} className="px-2 py-1 text-xs text-gray-400 hover:text-white underline">Undo</button>
      </div>
      {r.joined && <p data-was-here className="text-xs text-gray-400 mt-0.5">It was here already, and is not saved twice.</p>}
      {(r.isNew || r.visit) && <p className="text-xs text-gray-400 mt-0.5">
        {[r.isNew && "New bib", r.visit && r.visit.of > 1 && `Visit ${r.visit.number} of ${r.visit.of}`, r.visit && `mile ${r.visit.mile}`].filter(Boolean).join(" · ")}
      </p>}
      {warnings.map((w) => <p key={w} className="text-xs text-amber-400 mt-1">⚠ {w}</p>)}
      {r.flag && r.flag !== "off_course" && <button type="button" onClick={async () => { if (await accept()) onUndone?.(); }} className="mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/40 text-amber-400 hover:bg-amber-500/20">Entry is right</button>}
    </div>
  );
}
