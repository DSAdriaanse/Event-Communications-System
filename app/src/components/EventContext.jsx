import { createContext, useContext, useState, useEffect } from "react";
import { db } from "@/api/ecs";
import { pb } from "@/api/pb";

const EventContext = createContext(null);

export function EventProvider({ children }) {
  const [events, setEvents] = useState([]);
  const [activeEventId, setActiveEventId] = useState(() => localStorage.getItem("activeEventId") || null);
  const [loading, setLoading] = useState(true);

  const loadEvents = async () => {
    let data = [];
    if (pb.authStore.isValid) {
      try { data = await db.events.list("-date"); } catch { data = []; }
    }
    setEvents(data);
    setLoading(false);
    // Auto-select first active event if none selected
    if (!localStorage.getItem("activeEventId") && data.length > 0) {
      const active = data.find(e => e.status === "Active") || data[0];
      setActiveEventId(active.id);
      localStorage.setItem("activeEventId", active.id);
    }
  };

  // Events are only readable with a session, so (re)load whenever the login state changes.
  useEffect(() => {
    loadEvents();
    const offAuth = pb.authStore.onChange(() => { loadEvents(); });
    // Event settings (e.g. module switches) change live for everyone viewing the event.
    let t = null;
    const offLive = db.events.subscribe(() => { clearTimeout(t); t = setTimeout(loadEvents, 300); });
    return () => { offAuth(); offLive(); clearTimeout(t); };
  }, []);

  // Races of the active event, for the race tags shown next to bibs
  const [races, setRaces] = useState([]);
  useEffect(() => {
    let gone = false, t = null;
    const loadRaces = async () => {
      let list = [];
      if (activeEventId && pb.authStore.isValid) {
        try { list = await db.races.filter({ event_id: activeEventId }, "sort_order,created_date"); } catch { return; }
      }
      if (!gone) setRaces(list);
    };
    setRaces([]);
    loadRaces();
    const refresh = () => { clearTimeout(t); t = setTimeout(loadRaces, 300); };
    const offLive = db.races.subscribe(refresh);
    const offAuth = pb.authStore.onChange(refresh);
    return () => { gone = true; clearTimeout(t); offLive(); offAuth(); };
  }, [activeEventId]);

  const selectEvent = (id) => {
    setActiveEventId(id);
    localStorage.setItem("activeEventId", id);
  };

  const activeEvent = events.find(e => e.id === activeEventId) || null;

  return (
    <EventContext.Provider value={{ events, activeEvent, activeEventId, races, selectEvent, loadEvents, loading }}>
      {children}
    </EventContext.Provider>
  );
}

export function useEvent() {
  return useContext(EventContext);
}