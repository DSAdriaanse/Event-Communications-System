// Pace is shown and typed as minutes per mile ("17:08"). It is stored as miles per hour, which is what the arithmetic needs.

/** 3.5 mph -> "17:09 /mi"; "" when there is none. */
export function formatPace(mph, unit = " /mi") {
  if (!(mph > 0)) return "";
  const s = Math.round(3600 / mph);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}${unit}`;
}

/** "17:08", "17" or "17.5" (minutes per mile) -> mph; 0 for empty; null when it is not a pace. */
export function parsePace(text) {
  const t = String(text ?? "").trim();
  if (!t) return 0;
  const m = /^(\d{1,3})(?::([0-5]\d)|(\.\d+))?$/.exec(t);
  const min = m ? Number(m[1]) + Number(m[2] || 0) / 60 + Number(m[3] || 0) : 0;
  return min >= 0.05 && min <= 240 ? 60 / min : null;     // 0:03 per mile is faster than sound
}
