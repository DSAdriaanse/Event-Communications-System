import { useEffect, useState } from "react";
import { db } from "@/api/ecs";
import { now, startClock } from "@/lib/clock";
import { nextSlot, slotDone, taskState } from "@/lib/ncoTasks";
import { useOutbox } from "@/lib/outbox";
import { enterOther } from "@/lib/sightings";

const mine = new Map();        // task id -> { slot, until }: just marked done here, until the server's copy has it

/** { tasks: null or [{ ...task, state }], most urgent first, assignments, t }, kept up to date with the server and the clock. */
export function useNcoTasks(event) {
  const [data, setData] = useState(null);
  const [t, setT] = useState(() => now().getTime());
  const id = event?.id;
  useEffect(() => { startClock(); const i = setInterval(() => setT(now().getTime()), 5000); return () => clearInterval(i); }, []);
  useEffect(() => {
    setData(null);
    if (!id) return;
    let gone = false, timer = null;
    const load = async () => {
      try {
        const [tasks, assignments, operators] = await Promise.all([db.ncoTasks.filter({ event_id: id }), db.assignments.filter({ event_id: id }), db.operators.filter({ event_id: id })]);
        if (!gone) { setData({ tasks, assignments, operators }); setT(now().getTime()); }
      } catch { /* no connection: keep what is there, the clock goes on */ }
    };
    load();
    const refresh = () => { clearTimeout(timer); timer = setTimeout(load, 200); };
    const offs = [db.ncoTasks.subscribe(refresh), db.assignments.subscribe(refresh), db.operators.subscribe(refresh)];
    return () => { gone = true; clearTimeout(timer); offs.forEach((f) => f()); };
  }, [id]);
  const { entries } = useOutbox();
  const slotOf = (x) => [x.done_slot, mine.get(x.id)?.until > Date.now() ? mine.get(x.id).slot : "", ...entries.filter((e) => e.kind === "task" && e.data.taskId === x.id && !e.refused).map((e) => e.data.slot)].filter(Boolean).sort().pop() || "";
  const tasks = data && data.tasks.map((x) => { const y = { ...x, done_slot: slotOf(x) }; return { ...y, state: taskState(y, event, t) }; }).sort((a, b) => a.state.due - b.state.due || a.label.localeCompare(b.label));
  return { tasks, assignments: data?.assignments || [], operators: data?.operators || [], t };
}

export const myCallsign = () => localStorage.getItem("ecs_nco_callsign") || localStorage.getItem("ecs_callsign") || "";

/** Mark a task done and log it, now or when there is a connection again. Resolves to false when somebody else already did. */
export async function markDone(task, event, note = "") {
  const slot = new Date(slotDone(task, event, now().getTime())).toISOString();
  mine.set(task.id, { slot, until: Date.now() + 6000 });
  const r = await enterOther("task", event.id, { taskId: task.id, label: task.label, slot, note: note.trim() }, myCallsign().toUpperCase());
  if (r.refused) { mine.delete(task.id); throw new Error(r.refused); }
  return !r.result?.already;
}

/** Not done after all: the last slot is open again. */
export const undoDone = (task, event) => {
  const tz = event.timezone || "America/Phoenix", slot = Date.parse(task.done_slot);
  // the slot before it: the one from which the next is this one
  let before = slot - 1440 * 60000 - 60000;
  for (let n = nextSlot(task, tz, before); n < slot; n = nextSlot(task, tz, n)) before = n;
  mine.delete(task.id);
  return db.ncoTasks.update(task.id, { done_slot: new Date(before).toISOString(), done_at: "", done_by: "" });
};
