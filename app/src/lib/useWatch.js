import { steady } from "@/lib/steady";
import { useEffect, useMemo, useState } from "react";
import { db, stationReports } from "@/api/ecs";
import { now, startClock } from "@/lib/clock";
import { watchAll, withoutSkipped } from "@/lib/watch";

/**
 * What Timing and the timing report show, kept up to date with new entries and the clock.
 * { data: null or { participants, stops, stations, operators, reports }, all: see watchAll, t: ms, stale: true while the server cannot be reached }
 */
export function useWatch(eventId, races) {
  const [data, setData] = useState(null);
  const [t, setT] = useState(() => now().getTime());
  const [stale, setStale] = useState(false);

  useEffect(() => { startClock(); const i = setInterval(() => setT(now().getTime()), 5000); return () => clearInterval(i); }, []);

  useEffect(() => {
    setData(null);
    if (!eventId) return;
    let gone = false;
    const E = { event_id: eventId };
    const load = async () => {
      try {
        const [participants, stops, stations, operators] = await Promise.all([db.participants.filter(E), db.raceStops.filter(E, "position"), db.aideStations.filter(E), db.operators.filter(E)]);
        const reports = await stationReports(eventId);
        if (!gone) { setData({ participants: withoutSkipped(participants, reports.skipped), stops, stations, operators, reports }); setStale(false); setT(now().getTime()); }
      } catch { if (!gone) setStale(true); }
    };
    load();
    const refresh = steady(load);
    const offs = [db.participants, db.raceStops, db.aideStations].map((c) => c.subscribe(refresh));
    return () => { gone = true; refresh.stop(); offs.forEach((f) => f()); };
  }, [eventId]);

  const all = useMemo(() => (data ? watchAll(data.participants, races, data.stops, t) : []), [data, races, t]);
  return { data, all, t, stale };
}
