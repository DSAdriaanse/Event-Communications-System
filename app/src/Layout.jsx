import { steady } from "@/lib/steady";
import CopyBar from "@/components/CopyBar";
import LinkPrompt from "@/components/LinkPrompt";
import NetBar from "@/components/NetBar";
import Logo from "@/components/Logo";
import { ADMIN_PAGES, DEFAULT_SECTIONS, ONLINE_PAGES, TIMING_PAGE, withPages } from "@/lib/nav";
import WhoAndWhere from "@/components/WhoAndWhere";
import WorkOffline from "@/components/WorkOffline";
import OfflineReady from "@/components/OfflineReady";
import { useOffline } from "@/api/live";
import { arrange } from "@/lib/sidebar";
import { useSite } from "@/lib/site";
import TaskAlerts from "@/components/nco/TaskAlerts";
import EventClock from "@/components/EventClock";
import Copyright from "@/components/Copyright";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  WifiOff, Menu, X, ChevronDown, Maximize, Minimize, LogOut, GripVertical, Settings2, Sun, Moon
} from "lucide-react";
import { useTheme } from "@/lib/useTheme";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import { countReviews, db, setReading } from "@/api/ecs";
import { EventProvider, useEvent } from "@/components/EventContext";
import { PinGateProvider, useAuth } from "@/components/PinGate";
import { accessOf, isCopy, isModuleEnabled, modeFor, modeName, MODULES, NAMES, VIEW_ONLY } from "@/lib/modules";
import { notRead } from "@/lib/bulletins";
import { useLateDot } from "@/lib/useLateDot";
import { PageContext, setMode, useMode } from "@/lib/mode";
import { onWho, stationIn, who } from "@/lib/who";
import { ManualButton } from "@/components/ManualWindow";

const MODULE_PAGES = MODULES.map(m => m.page);

const NAV_ORDER_KEY = "ecs_nav_order";

/** The sidebar: the sections set for everybody, in the order of this device if it has its own and they did not change since. */
function loadNavGroups(system) {
  const base = arrange(DEFAULT_SECTIONS, system);
  try {
    const own = JSON.parse(localStorage.getItem(NAV_ORDER_KEY));
    const since = Array.isArray(own) ? "null" : own?.system;         // a plain list is from before there was a system-wide one
    return arrange(base, since === JSON.stringify(system) ? own.groups || own : null);
  } catch { return base; }
}

const saveNavGroups = (groups, system) => localStorage.setItem(NAV_ORDER_KEY, JSON.stringify({ system: JSON.stringify(system), groups }));

// Pages that are accessible without an active event
const ALWAYS_UNLOCKED = ["Events", "Landing", "APIInterface", "Configuration"];

function NavItems({ activeEventId, currentPageName, onNavigate, dots, editMode, navGroups, offPages, onDragEnd, offline }) {
  if (editMode) {
    return (
      <DragDropContext onDragEnd={onDragEnd}>
        {navGroups.map((group, gi) => (
          <div key={gi} className={gi > 0 ? "pt-3 border-t border-gray-800 mt-3" : ""}>
            <div className="px-3 pb-1 pt-1">
              <span className="text-[10px] font-semibold text-gray-600 uppercase tracking-widest">{group.label}</span>
            </div>
            <Droppable droppableId={String(gi)}>
              {(provided) => (
                <div ref={provided.innerRef} {...provided.droppableProps}>
                  {group.items.map(({ label, page, icon: Icon }, idx) => (
                    <Draggable key={page} draggableId={`${gi}-${page}`} index={idx}>
                      {(provided, snapshot) => (
                        <div
                          ref={provided.innerRef}
                          {...provided.draggableProps}
                          className={`flex items-center gap-2 px-2 py-2 rounded-lg text-sm font-medium text-gray-400 ${snapshot.isDragging ? "bg-gray-700 shadow-lg" : "bg-transparent"}`}
                        >
                          <div {...provided.dragHandleProps} className="text-gray-600 hover:text-gray-300 cursor-grab active:cursor-grabbing p-0.5">
                            <GripVertical className="w-4 h-4" />
                          </div>
                          <Icon className="w-4 h-4 flex-shrink-0" />
                          <span className="truncate">{label}</span>
                        </div>
                      )}
                    </Draggable>
                  ))}
                  {provided.placeholder}
                </div>
              )}
            </Droppable>
          </div>
        ))}
      </DragDropContext>
    );
  }

  return (
    <>
      {navGroups.map((group, gi) => (
        <div key={gi} className={gi > 0 ? "pt-3 border-t border-gray-800 mt-3" : ""}>
          <div className="px-3 pb-1 pt-1">
            <span className="text-[10px] font-semibold text-gray-600 uppercase tracking-widest">{group.label}</span>
          </div>
          {group.items.map(({ label, page, icon: Icon }) => {
            const active = currentPageName === page;
            const noNet = offline && ONLINE_PAGES.includes(page), locked = noNet || (!activeEventId && !ALWAYS_UNLOCKED.includes(page));
            if (locked) {
              return (
                <div key={page} data-needs-net={noNet ? page : undefined} title={noNet ? "Needs a connection" : undefined} className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-700 cursor-not-allowed select-none">
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {label}
                  {noNet && <WifiOff className="ml-auto w-3.5 h-3.5" />}
                </div>
              );
            }
            return (
              <Link
                key={page}
                to={createPageUrl(page)}
                onClick={onNavigate}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all relative ${
                  active
                    ? "bg-cyan-500/15 text-cyan-400 border border-cyan-500/20"
                    : "text-gray-400 hover:text-gray-200 hover:bg-gray-800"
                } ${offPages?.has(page) ? "opacity-50" : ""}`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                {label}
                {offPages?.has(page) && <span className="ml-auto text-[9px] uppercase tracking-wider text-amber-400/80 border border-amber-500/30 rounded px-1">off</span>}
                {dots[page] > 0 && (
                  <span className="absolute right-2 w-2 h-2 rounded-full bg-red-500 new-dot" />
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

function EventSelector() {
  const { events, activeEvent, selectEvent } = useEvent();
  return (
    <div className="px-3 py-2 border-b border-gray-800">
      <label className="text-xs text-gray-600 mb-1 block uppercase tracking-wider">Active Event</label>
      <div className="relative">
        <select
          value={activeEvent?.id || ""}
          onChange={e => selectEvent(e.target.value)}
          className="w-full bg-gray-800 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-cyan-300 font-medium focus:outline-none focus:border-cyan-500/50 appearance-none pr-7"
        >
          <option value="">— No Event —</option>
          {events.map(ev => (
            <option key={ev.id} value={ev.id}>{ev.name}</option>
          ))}
        </select>
        <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-500 pointer-events-none" />
      </div>
    </div>
  );
}

function LayoutInner({ children, currentPageName }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [counted, setDots] = useState({});        // page -> how many messages or requests nobody has acknowledged yet
  const { branding, sidebar } = useSite();
  const [sections, setSections] = useState(() => loadNavGroups(sidebar));
  useEffect(() => setSections(loadNavGroups(sidebar)), [sidebar]);
  const navGroups = withPages(sections);
  const [editMode, setEditMode] = useState(false);
  const { activeEventId, activeEvent, races } = useEvent();
  const { auth, logout, isAdmin } = useAuth();
  const { theme, setTheme } = useTheme();

  // What this mode has (lib/modules.js). An admin has everything; what is off for all modes is dimmed.
  const mode = useMode();
  const off = new Set(isAdmin && !mode ? MODULE_PAGES.filter(p => !isModuleEnabled(activeEvent, p)) : Object.keys(NAMES).filter(p => accessOf(activeEvent, p, mode) === "off"));
  if (mode && races.length === 0) { off.add("BibWatch"); if (accessOf(activeEvent, "Races", mode) !== "modify") off.add("Races"); }     // nothing to see until there is a race
  const visibleGroups = navGroups.map(g => ({ ...g, items: g.items.filter(i => (!mode || !off.has(i.page)) && (isAdmin || !ADMIN_PAGES.includes(i.page))) })).filter(g => g.items.length > 0);
  const access = activeEvent ? accessOf(activeEvent, currentPageName, mode) : "modify";
  const readOnly = access === "read" && !VIEW_ONLY.includes(currentPageName);
  const other = access === "modify" ? "" : modeFor(activeEvent, currentPageName, access === "off" ? "open" : "modify");
  useLayoutEffect(() => { setReading(readOnly && isCopy(activeEvent) ? "copy" : readOnly); return () => setReading(false); }, [readOnly, currentPageName, activeEvent]);
  const offline = useOffline(), wasOffline = useRef({});
  // whether this page was opened without a connection
  if (wasOffline.current.page !== currentPageName) wasOffline.current = { page: currentPageName, offline };
  const closed = offline && ONLINE_PAGES.includes(currentPageName) && (currentPageName === TIMING_PAGE || wasOffline.current.offline);
  if (!offline) wasOffline.current.offline = false;
  const late = useLateDot(activeEventId, races, accessOf(activeEvent, "BibWatch", mode) === "modify"), dots = { ...counted, BibWatch: late };
  const waiting = visibleGroups.some((g) => g.items.some((i) => dots[i.page] > 0));          // for the menu button of a phone
  const pageDisabled = !!activeEvent && (isCopy(activeEvent) ? access === "off" : !!mode && off.has(currentPageName));

  const handleDragEnd = (result) => {
    if (!result.destination) return;
    const srcGroup = parseInt(result.source.droppableId);
    const dstGroup = parseInt(result.destination.droppableId);
    const updated = sections.map(g => ({ ...g, items: [...g.items] }));
    const [moved] = updated[srcGroup].items.splice(result.source.index, 1);
    updated[dstGroup].items.splice(result.destination.index, 0, moved);
    setSections(updated);
    saveNavGroups(updated, sidebar);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  // Load unacknowledged messages count
  useEffect(() => {
    const loadUnackedCount = async () => {
      if (!activeEventId) {
        setDots({});
        return;
      }
      try {
        const [Communications, ResourceRequests, Review] = await Promise.all([db.eventLogs.count({ event_id: activeEventId, type: "communication", acknowledged: false }), db.resourceRequests.count({ event_id: activeEventId, acknowledged: false }), countReviews(activeEventId)]);
        setDots((d) => ({ ...d, Communications, ResourceRequests, Review }));
      } catch { /* offline: keep the last count */ }
      try {
        const E = { event_id: activeEventId }, [list, acks, stations] = await Promise.all([db.bulletins.filter(E), db.bulletinAcks.filter(E), db.aideStations.filter(E)]);
        setDots((d) => ({ ...d, Bulletins: notRead(list, acks, stationIn(stations, who())?.id, stations).length }));
      } catch { /* the same */ }
    };
    loadUnackedCount();
    // live updates keep it right; once a minute in case one was missed
    const interval = setInterval(loadUnackedCount, 60000);
    const refresh = steady(loadUnackedCount);
    const offs = [db.eventLogs.subscribe(refresh), db.resourceRequests.subscribe(refresh), db.reviews.subscribe(refresh), db.bulletins.subscribe(refresh), db.bulletinAcks.subscribe(refresh), onWho(refresh)];
    return () => {
      clearInterval(interval);
      refresh.stop();
      offs.forEach((f) => f());
    };
  }, [activeEventId]);

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex">
      <style>{`
        :root {
          --accent: #22d3ee;
          --accent-dim: #0891b2;
          --danger: #ef4444;
          --warning: #f59e0b;
          --success: #22c55e;
        }
        * { box-sizing: border-box; }
        body { background: #030712; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: #111827; }
        ::-webkit-scrollbar-thumb { background: #374151; border-radius: 3px; }
      `}</style>

      {/* Sidebar Desktop */}
      <aside className={`hidden lg:flex flex-col bg-gray-900 border-r border-gray-800 fixed top-[var(--bar)] h-[calc(100%-var(--bar))] z-40 transition-all duration-300 ${sidebarCollapsed ? "w-14" : "w-60"}`}>
        <div className={`px-3 py-4 border-b border-gray-800 flex items-center ${sidebarCollapsed ? "justify-center" : "justify-between gap-2"}`}>
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <Logo />
              <div className="min-w-0">
                <p data-brand className="text-sm font-bold text-white tracking-wide truncate">{branding.short || branding.app_short}</p>
                <p className="text-xs text-gray-500 leading-tight">{branding.app}</p>
              </div>
            </div>
          )}
          {sidebarCollapsed && (
            <Logo />
          )}
          <button onClick={() => setSidebarCollapsed(c => !c)} className="text-gray-600 hover:text-gray-300 transition-colors flex-shrink-0" title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {sidebarCollapsed ? <Menu className="w-4 h-4" /> : <X className="w-4 h-4" />}
          </button>
        </div>

        <div className={`border-b border-gray-800 py-2 text-center text-white ${sidebarCollapsed ? "text-[11px]" : "text-xl"}`}>
          <EventClock tz={activeEvent?.timezone} seconds={!sidebarCollapsed} />
        </div>

        {!sidebarCollapsed && isAdmin && <EventSelector />}
        {!sidebarCollapsed && !isAdmin && activeEvent && (
          <div className="px-3 py-2 border-b border-gray-800">
            <p className="text-xs text-gray-600 uppercase tracking-wider mb-1">Active Event</p>
            <p className="text-xs text-cyan-300 font-semibold truncate">{activeEvent.name}</p>
          </div>
        )}

        {!sidebarCollapsed && activeEventId && <WhoAndWhere key={activeEventId} eventId={activeEventId} />}

        <nav className="flex-1 px-2 py-4 overflow-y-auto space-y-0.5">
          {sidebarCollapsed ? (
            visibleGroups.flatMap(g => g.items).map(({ page, icon: Icon, label }) => {
              const active = currentPageName === page;
              const noNet = offline && ONLINE_PAGES.includes(page), locked = noNet || (!activeEventId && !ALWAYS_UNLOCKED.includes(page));
              if (locked) return (
                <div key={page} title={noNet ? `${label}: needs a connection` : label} className="flex items-center justify-center px-1 py-2.5 rounded-lg text-gray-700 cursor-not-allowed">
                  <Icon className="w-4 h-4 flex-shrink-0" />
                </div>
              );
              return (
                <Link key={page} to={createPageUrl(page)} title={label}
                  className={`flex items-center justify-center px-1 py-2.5 rounded-lg transition-all relative ${active ? "bg-cyan-500/15 text-cyan-400 border border-cyan-500/20" : "text-gray-400 hover:text-gray-200 hover:bg-gray-800"}`}>
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {dots[page] > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500 new-dot" />
                  )}
                </Link>
              );
            })
          ) : (
            <NavItems activeEventId={activeEventId} currentPageName={currentPageName} dots={dots} editMode={editMode} navGroups={editMode ? navGroups : visibleGroups} offPages={isAdmin && !mode ? off : null} onDragEnd={handleDragEnd} offline={offline} />
          )}
        </nav>

        <div className={`px-3 py-3 border-t border-gray-800 space-y-2 ${sidebarCollapsed ? "flex flex-col items-center" : ""}`}>
          {!sidebarCollapsed && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-gray-600">v2.0 · {isAdmin ? <span className="text-cyan-500 font-bold">ADMIN</span> : <span className="text-green-400">{modeName(mode)}</span>}</p>
              <button onClick={toggleFullscreen} className="text-gray-600 hover:text-gray-300 transition-colors" title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}>
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          )}
          {!sidebarCollapsed && activeEventId && <OfflineReady all eventId={activeEventId} />}
          {activeEventId && <WorkOffline small={sidebarCollapsed} eventId={activeEventId} className="px-2 py-1.5 text-xs" />}
          <ManualButton page={currentPageName} small={sidebarCollapsed} className="px-2 py-1.5 text-xs text-gray-600" />
          {!sidebarCollapsed && (
            <button
              onClick={() => setTheme(t => t === "dark" ? "hc" : "dark")}
              className="w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-lg transition-all text-gray-600 hover:text-gray-300 hover:bg-gray-800"
              title={theme === "dark" ? "Switch to High Contrast" : "Switch to Dark"}
            >
              {theme === "hc" ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              {theme === "hc" ? "Dark Theme" : "High Contrast"}
            </button>
          )}
          {sidebarCollapsed && (
            <button
              onClick={() => setTheme(t => t === "dark" ? "hc" : "dark")}
              title={theme === "dark" ? "High Contrast" : "Dark Theme"}
              className="flex items-center justify-center p-1.5 text-gray-600 hover:text-gray-300 hover:bg-gray-800 rounded-lg transition-all"
            >
              {theme === "hc" ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>
          )}
          {!sidebarCollapsed && (
            <button
              onClick={() => setEditMode(e => !e)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-lg transition-all ${editMode ? "text-cyan-400 bg-cyan-500/10 hover:bg-cyan-500/20" : "text-gray-600 hover:text-gray-300 hover:bg-gray-800"}`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              {editMode ? "Done Editing" : "Edit Sidebar"}
            </button>
          )}
          {!sidebarCollapsed && editMode && (
            <button onClick={() => { localStorage.removeItem(NAV_ORDER_KEY); setSections(loadNavGroups(sidebar)); }} className="w-full px-2 py-1 text-left text-xs text-gray-600 hover:text-gray-300">Only on this device. Reset</button>
          )}
          {sidebarCollapsed ? (
            <button onClick={logout} title="Sign Out" className="flex items-center justify-center p-1.5 text-gray-600 hover:text-red-400 hover:bg-gray-800 rounded-lg transition-all">
              <LogOut className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button onClick={logout} className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-gray-600 hover:text-red-400 hover:bg-gray-800 rounded-lg transition-all">
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </aside>

      {/* Mobile header */}
      <div style={{ paddingTop: "var(--safe)", paddingLeft: "max(1rem, env(safe-area-inset-left, 0px))", paddingRight: "max(0.5rem, env(safe-area-inset-right, 0px))" }} className={`lg:hidden fixed top-[var(--bar)] left-0 right-0 z-50 bg-gray-900 border-b border-gray-800 h-auto flex items-center justify-between ${currentPageName === "BibMobile" ? "hidden" : ""}`}>
        <div className="flex items-center gap-2 min-w-0">
          <Logo box="w-6 h-6 rounded" icon="w-4 h-4" />
          <span className="text-sm font-bold text-white truncate">{`${branding.short} ${branding.app_short}`.trim()}</span>
        </div>
        <EventClock tz={activeEvent?.timezone} className="ml-auto mr-1 text-sm text-white" />
        <button onClick={() => setMobileOpen(!mobileOpen)} aria-label={mobileOpen ? "Close menu" : waiting ? "Open menu, something new" : "Open menu"} className="relative w-12 h-12 flex items-center justify-center text-gray-400 hover:text-white touch-manipulation">
          {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          {waiting && !mobileOpen && <span data-menu-dot className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-red-500 new-dot" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/60 cursor-pointer" onClick={() => setMobileOpen(false)}>
          <div style={{ paddingTop: "calc(4rem + var(--bar) + var(--safe))" }} className="w-60 h-full bg-gray-900 border-r border-gray-800 overflow-y-auto cursor-default" onClick={e => e.stopPropagation()}>
            <div className="px-3 py-2">
              {isAdmin ? <EventSelector /> : activeEvent && (
                <div className="py-1">
                  <p className="text-xs text-gray-600 uppercase tracking-wider mb-1">Active Event</p>
                  <p className="text-xs text-cyan-300 font-semibold truncate">{activeEvent.name}</p>
                </div>
              )}
            </div>
            {activeEventId && <WhoAndWhere key={activeEventId} eventId={activeEventId} className="px-6" />}
            <div className="px-3 py-2 space-y-0.5">
              <NavItems activeEventId={activeEventId} currentPageName={currentPageName} onNavigate={() => setMobileOpen(false)} dots={dots} editMode={false} navGroups={visibleGroups} offPages={isAdmin && !mode ? off : null} onDragEnd={handleDragEnd} offline={offline} />
            </div>
            <div style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom, 0px))" }} className="px-3 pt-3 mt-2 border-t border-gray-800">
              {activeEventId && <div className="px-3 pb-2"><OfflineReady all eventId={activeEventId} /></div>}
              {activeEventId && <WorkOffline eventId={activeEventId} className="px-3 py-2.5 text-sm" />}
              <button onClick={() => setTheme(t => t === "dark" ? "hc" : "dark")} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-400 hover:bg-gray-800">
                {theme === "hc" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />} {theme === "hc" ? "Dark Theme" : "High Contrast"}
              </button>
              <button onClick={logout} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-400 hover:text-red-400 hover:bg-gray-800">
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main content */}
      <main className={`flex-1 min-w-0 overflow-x-auto pt-0 lg:pt-0 min-h-screen transition-all duration-300 ${currentPageName === "BibMobile" ? "" : (sidebarCollapsed ? "lg:ml-14" : "lg:ml-60")}`}>
        <div style={currentPageName === "BibMobile" ? undefined : { paddingTop: "calc(3rem + var(--safe))" }} className={`${currentPageName === "BibMobile" ? "" : "lg:!pt-0"} h-full`}>
          {/* one place for all pages: its windows stay open when the page under it opens or closes */}
          {activeEvent?.copy && <CopyBar event={activeEvent} bare={["Events", "Configuration"].includes(currentPageName)} />}
          {activeEvent?.backup && !activeEvent.copy && activeEvent.status === "Active" && <LinkPrompt event={activeEvent} />}
          {pageDisabled ? (
            <div className="min-h-[60vh] flex items-center justify-center p-6">
              <div className="max-w-sm text-center space-y-2">
                {isCopy(activeEvent) ? <>
                  <p className="text-white font-semibold">{NAMES[currentPageName] || "Mobile Entry"} is not on the backup server</p>
                  <p className="text-sm text-gray-500">This event is a copy, so nothing can be entered here until net control goes local.</p>
                </> : other ? <>
                  <p className="text-white font-semibold">{NAMES[currentPageName]} is not part of {modeName(mode)}</p>
                  <button type="button" data-switch-mode onClick={() => setMode(other, isAdmin)} className="px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 text-gray-950">Switch to {modeName(other)}</button>
                </> : ["Races", "BibWatch"].includes(currentPageName) && access !== "off" ? <p className="text-white font-semibold">This event has no races</p> : <>
                  <p className="text-white font-semibold">This module is not enabled for this event</p>
                  <p className="text-sm text-gray-500">Ask your event administrator if you need it turned on.</p>
                </>}
              </div>
            </div>
          ) : <>
            {closed && (
              <div data-closed-offline className="min-h-[60vh] flex items-center justify-center p-6">
                <div className="max-w-sm text-center space-y-2">
                  <WifiOff className="w-7 h-7 mx-auto text-gray-600" />
                  <p className="text-white font-semibold">This page needs a connection</p>
                  <p className="text-sm text-gray-500">{currentPageName === TIMING_PAGE ? "Without one, ECS does not know who checked in at other stations, so the times here would be wrong. It comes back by itself." : "It comes back by itself when you are online again."}</p>
                </div>
              </div>
            )}
            {/* kept, not removed: a half-filled form is still there afterwards */}
            {activeEvent?.backup && !activeEvent.copy && activeEvent.status === "Active" && !closed && <NetBar event={activeEvent} />}
            {readOnly && !closed && !isCopy(activeEvent) && <p data-read-only className="px-4 sm:px-6 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400 bg-gray-900 border-b border-gray-800">Read only for {modeName(mode)}.{other && <button type="button" data-switch-mode onClick={() => setMode(other, isAdmin)} className="text-cyan-400 hover:underline">Switch to {modeName(other)} to edit</button>}</p>}
            <div data-access={readOnly ? "read" : undefined} className={closed ? "hidden" : "contents"}><PageContext.Provider value={currentPageName}>{children}</PageContext.Provider></div>
          </>}
          {/* sits in the page's own bottom margin, so it adds no scrolling */}
          <Copyright className="relative -mt-7" />
        </div>
      </main>
      <TaskAlerts event={activeEvent} />
    </div>
  );
}

export default function Layout({ children, currentPageName }) {
  return (
    <EventProvider>
      <PinGateProvider>
        <LayoutInner currentPageName={currentPageName}>{children}</LayoutInner>
      </PinGateProvider>
    </EventProvider>
  );
}