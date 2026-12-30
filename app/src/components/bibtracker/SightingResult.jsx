import { FLAG_TEXT, typeLabel } from "@/lib/sightings";
import { formatEventTime } from "@/lib/eventTime";

/** What happened to the last entry, with anything that looks wrong about it. */
export default function SightingResult({ entry, tz, onUndone }) {
  const { result: r, error, undo, accept } = entry;
  if (error) return <div role="alert" className="px-4 py-3 rounded-xl bg-red-500/15 border border-red-500/30 text-sm font-semibold text-red-400">{error}</div>;
  if (!r) return null;
  if (r.undone) return <div className="px-4 py-2.5 rounded-xl bg-gray-800 border border-gray-700 text-sm text-gray-400">Bib {r.bib}: entry removed.</div>;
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
      {(r.isNew || r.visit) && <p className="text-xs text-gray-400 mt-0.5">
        {[r.isNew && "New bib", r.visit && r.visit.of > 1 && `Visit ${r.visit.number} of ${r.visit.of}`, r.visit && `mile ${r.visit.mile}`].filter(Boolean).join(" · ")}
      </p>}
      {warnings.map((w) => <p key={w} className="text-xs text-amber-400 mt-1">⚠ {w}</p>)}
      {r.flag && r.flag !== "off_course" && <button type="button" onClick={async () => { if (await accept()) onUndone?.(); }} className="mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/40 text-amber-400 hover:bg-amber-500/20">Entry is right</button>}
    </div>
  );
}
