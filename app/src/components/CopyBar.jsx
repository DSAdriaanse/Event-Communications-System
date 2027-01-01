import { formatEventDate, formatEventDateTime, formatEventTime } from "@/lib/eventTime";

/** On the backup server, over every page of an event that is a copy: how old it is. */
export default function CopyBar({ event }) {
  const { at, state, why } = event.copy, tz = event.timezone, today = formatEventDate(at, tz) === formatEventDate(new Date().toISOString(), tz);
  return <p data-copy-bar={state} role="status" className={`px-4 sm:px-6 py-2 text-xs border-b ${state === "ok" ? "text-gray-300 bg-gray-900 border-gray-800" : "text-amber-300 bg-amber-500/10 border-amber-500/30"}`}>
    <b>Backup server: everything here is as of {(today ? formatEventTime : formatEventDateTime)(at, tz, false)}.</b> It is a copy, and can only be read. {state !== "ok" && why}
  </p>;
}
