import { steady } from "@/lib/steady";
import { createContext, useContext, useRef, useState, useEffect } from "react";
import { openedFromCopy } from "@/api/copy";
import { db, fetchRows } from "@/api/ecs";
import { resync, serverDown } from "@/api/live";
import { pb } from "@/api/pb";

const EventContext = createContext(null);

export function EventProvider({ children }) {
  const [events, setEvents] = useState([]);
  const [activeEventId, setActiveEventId] = useState(() => localStorage.getItem("activeEventId") || null);
  const [loading, setLoading] = useState(true);

  const known = useRef([]);
  const readable = () => pb.authStore.isValid || openedFromCopy();

  const loadEvents = async () => {
    let data = [];
    if (readable()) {
      try {
        // without a connection the ones on the page stay: the copy on this device has one event only, and may be older
        if (known.current.length && serverDown()) return;
        data = known.current.length ? await fetchRows("events", {}, "-date") : await db.events.list("-date");
      } catch (e) { if (!e?.status && known.current.length) return; data = []; }
    }
    known.current = data;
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
    const refresh = steady(loadEvents), offLive = db.events.subscribe(refresh);
    return () => { offAuth(); offLive(); refresh.stop(); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // Races of the active event, for the race tags shown next to bibs
  const [races, setRaces] = useState([]);
  useEffect(() => {
    let gone = false;
    const loadRaces = async () => {
      let list = [];
      if (activeEventId && readable()) {
        try { list = await db.races.filter({ event_id: activeEventId }, "sort_order,created_date"); } catch { return; }
      }
      if (!gone) setRaces(list);
    };
    setRaces([]);
    loadRaces();
    const refresh = steady(loadRaces);
    const offLive = db.races.subscribe(refresh);
    const offAuth = pb.authStore.onChange(refresh);
    return () => { gone = true; refresh.stop(); offLive(); offAuth(); };
  }, [activeEventId]);

  const selectEvent = (id) => {
    setActiveEventId(id);
    localStorage.setItem("activeEventId", id);
  };

  const activeEvent = events.find(e => e.id === activeEventId) || null;

  // On the backup server: a new copy comes in past the live updates, so every page fetches again.
  const isCopy = !!activeEvent?.copy, copied = useRef("");
  copied.current = activeEvent?.copy?.copied_at || "";
  useEffect(() => {
    if (!isCopy) return;
    return db.backupCopies.subscribe((e) => {
      if (e.type === "resync" || e.data?.event_id !== activeEventId) return;
      if (e.data.copied_at !== copied.current) resync(); else loadEvents();
    });
  }, [isCopy, activeEventId]);   // eslint-disable-line react-hooks/exhaustive-deps

  // On the main server: net control's work from the backup server came in the same way.
  const merged = activeEvent?.merged || "", seen = useRef({ id: "", merged: "" });
  useEffect(() => {
    const was = seen.current;
    seen.current = { id: activeEventId, merged };
    if (was.id === activeEventId && merged && merged !== was.merged) resync();
  }, [activeEventId, merged]);

  return (
    <EventContext.Provider value={{ events, activeEvent, activeEventId, races, selectEvent, loadEvents, loading }}>
      {children}
    </EventContext.Provider>
  );
}

export function useEvent() {
  return useContext(EventContext);
}