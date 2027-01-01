// For the red dot at Timing: how many are late or overdue, and not checked on. The same list as on the page (lib/watch.js).
import { useEffect, useState } from "react";
import { db, stationReports } from "@/api/ecs";
import { useOffline } from "@/api/live";
import { now, startClock } from "@/lib/clock";
import { steady } from "@/lib/steady";
import { lateOnes, watchAll, withoutSkipped } from "@/lib/watch";

/** on: this device works as net control. 0 without a connection: with old times it would call people late who checked in long ago. */
export function useLateDot(eventId, races, on) {
  const offline = useOffline(), active = !!on && !offline && !!eventId && races.length > 0, [data, setData] = useState(null), [t, setT] = useState(0);
  useEffect(() => {
    setData(null);
    if (!active) return;
    let gone = false;
    startClock();
    const E = { event_id: eventId };
    const load = async () => {
      const [participants, stops, reports] = await Promise.all([db.participants.filter(E), db.raceStops.filter(E, "position"), stationReports(eventId)]);
      if (!gone) { setData({ participants: withoutSkipped(participants, reports.skipped), stops }); setT(now().getTime()); }
    };
    // a cue, not the list itself: not for every single entry
    const refresh = steady(load, 2000, 15000), offs = [db.participants, db.raceStops].map((c) => c.subscribe(refresh)), clock = setInterval(() => setT(now().getTime()), 20000);
    load().catch(refresh);
    return () => { gone = true; refresh.stop(); clearInterval(clock); offs.forEach((f) => f()); };
  }, [eventId, active]);
  return active && data ? lateOnes(watchAll(data.participants, races, data.stops, t || now().getTime())).length : 0;
}
