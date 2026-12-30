// When NCO tasks are due. Pure: they run on the event's clock, so every device agrees and nothing drifts.
import { fromEventLocalInput, toEventLocalInput } from "./eventTime.js";

const MIN = 60 * 1000, DAY = 1440;
export const LEAD_MS = 5 * MIN;        // announced this long before
export const GRACE_MS = 5 * MIN;       // due for this long, then overdue
export const STEPS = [[10, "10 minutes"], [15, "15 minutes"], [20, "20 minutes"], [30, "30 minutes"], [60, "hour"], [120, "2 hours"], [180, "3 hours"], [240, "4 hours"], [360, "6 hours"], [480, "8 hours"], [720, "12 hours"], [1440, "day"]];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Spread over the hour, so that they do not all come at once. */
export const STANDARD = [
  { label: "Net Roll Call / Check-ins", description: "Announce net, invite check-ins, confirm all stations are on frequency", every_min: 60, offset_min: 0 },
  { label: "Poll Station Status", description: "Contact each aide station, confirm status (Active/Standby/Closed) and staffing", every_min: 60, offset_min: 30 },
  { label: "Message Log Review", description: "Review unacknowledged messages, follow up on any Priority or Emergency traffic", every_min: 60, offset_min: 45 },
  { label: "Situation Report (SITREP)", description: "Collect and relay any medical, resource, or logistical updates from stations", every_min: 120, offset_min: 15 },
  { label: "Medical Incident Summary", description: "Request medical stats from all aide stations (treatments, transports, holds)", every_min: 240, offset_min: 75 },
  { label: "Resource / Supply Check", description: "Ask stations if any supplies, relief operators, or equipment are needed", every_min: 240, offset_min: 195 },
  { label: "Operator Welfare Check", description: "Confirm all operators are comfortable: hydration, shade, breaks needed", every_min: 240, offset_min: 140 },
  { label: "Frequency / Interference Check", description: "Confirm primary and backup frequencies are clear, no QRM or desense", every_min: 0, times: "05:50,11:50,17:50,23:50" },
  { label: "Time Hack / Net Time", description: "Announce current time on net for logging synchronization", every_min: 0, times: "05:55,17:55" },
  { label: "Backup Frequency Test", description: "Brief test of backup/tactical frequency, confirm all stations can copy", every_min: 0, times: "08:20,20:20" },
];

/** Minutes past midnight at which a task is due, in order. */
export function minutesOfDay(task) {
  if (task.times) return [...new Set(task.times.split(",").map(toMin))].sort((a, b) => a - b);
  const every = task.every_min || 60, out = [];
  for (let m = (task.offset_min || 0) % every; m < DAY; m += every) out.push(m);
  return out;
}

/** "Every 2 hours at :15", "Every 4 hours, from 02:20", "At 06:00 and 18:00". */
export function scheduleText(task) {
  const m = minutesOfDay(task);
  if (task.times) return `At ${m.map(hhmm).join(", ").replace(/, ([^,]*)$/, " and $1")}`;
  const every = task.every_min || 60, step = STEPS.find(([s]) => s === every)?.[1] || `${every} minutes`;
  if (every <= 60) return `Every ${step} at ${every === 60 ? hhmm(m[0]).slice(2) : m.filter((x) => x < 60).map((x) => hhmm(x).slice(2)).join(", ")}`;
  return `Every ${step}, from ${hhmm(m[0])}`;
}

// The slot next to ms: dir 1 = the first one after it, -1 = the last one at or before it.
function near(task, tz, ms, dir) {
  const mins = minutesOfDay(task), local = toEventLocalInput(new Date(ms).toISOString(), tz);
  for (let d = 0; d < 3; d++) {
    const day = new Date(Date.parse(`${local.slice(0, 10)}T00:00:00Z`) + dir * d * DAY * MIN).toISOString().slice(0, 10);
    for (const m of dir > 0 ? mins : [...mins].reverse()) {
      if (d === 0 && (dir > 0 ? m < toMin(local.slice(11)) - 60 : m > toMin(local.slice(11)) + 60)) continue;     // an hour of room for a clock change
      const t = Date.parse(fromEventLocalInput(`${day}T${hhmm(m)}`, tz));
      if (dir > 0 ? t > ms : t <= ms) return t;
    }
  }
  return ms + dir * DAY * MIN;
}
export const nextSlot = (task, tz, ms) => near(task, tz, ms, 1);
export const lastSlot = (task, tz, ms) => near(task, tz, ms, -1);

/**
 * { due: ms of the oldest slot nobody took care of, late: ms past it, level: overdue | due | soon | ok }.
 * Nothing is due before the event starts or before the task existed.
 */
export function taskState(task, event, t) {
  const tz = event?.timezone || "America/Phoenix", ms = (s) => Date.parse(s) || 0;
  const start = ms(event?.start_datetime);
  const from = Math.max(ms(task.done_slot), ms(task.since), start && start - 1);
  const due = nextSlot(task, tz, from), late = t - due;
  return { due, late, level: late >= GRACE_MS ? "overdue" : late >= 0 ? "due" : late >= -LEAD_MS ? "soon" : "ok" };
}

/** The slot that "Done" at t takes care of: everything up to now, and the next one if it is announced already or nothing is open. */
export function slotDone(task, event, t) {
  const tz = event?.timezone || "America/Phoenix", { due, late } = taskState(task, event, t);
  if (late < 0) return due;
  const next = nextSlot(task, tz, t);
  return next - t <= LEAD_MS ? next : lastSlot(task, tz, t);
}

/**
 * Is this callsign net control now? As the event's net control callsign, or with the role Net Control Operator: on an assignment, within
 * its times, or on the operator when there is no such assignment.
 */
const NCO = "Net Control Operator";
export function isNetControl(callsign, event, assignments, t, operators = []) {
  const me = String(callsign || "").trim().toUpperCase();
  if (!me) return false;
  if (String(event?.net_control_callsign || "").trim().toUpperCase() === me) return true;
  const is = (x) => String(x || "").trim().toUpperCase() === me;
  const shifts = assignments.filter((a) => a.role === NCO && is(a.operator_callsign) && a.status !== "Cancelled");
  if (!shifts.length) return operators.some((o) => o.role === NCO && is(o.callsign));
  return shifts.some((a) => a.status !== "Completed" && !(Date.parse(a.start_time) > t) && !(Date.parse(a.end_time) < t));
}
