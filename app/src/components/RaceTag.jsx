import { brightness } from "@/lib/overlays";

export const RACE_COLORS = ["#f97316", "#38bdf8", "#a3e635", "#e879f9", "#facc15", "#2dd4bf"];

/** Colored label of a race. Shown only where it tells something: pass `races` to hide it when there is just one. */
export default function RaceTag({ race, races, className = "" }) {
  if (!race || (races && races.length < 2)) return null;
  const color = race.color || RACE_COLORS[0];
  return (
    <span data-race-tag={race.id} title={race.name} className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${className}`}
      style={{ background: color, color: brightness(color) > 0.55 ? "#030712" : "#ffffff" }}>
      {race.label || race.name}
    </span>
  );
}
