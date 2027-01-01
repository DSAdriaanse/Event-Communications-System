// Every page in the sidebar, and the sections it has when nothing was changed.
import { Table2, BookOpen, CalendarClock, CalendarDays, ClipboardList, FileText, Flag, FolderOpen, GitCompareArrows, Hash, Info, ListChecks, MapPin, Megaphone, MessageSquare, PackageSearch, Printer, Radio, RadioTower, Rows3, Send, Shield, SlidersHorizontal, Smartphone, Terminal, Timer, Users, Wifi, Zap } from "lucide-react";
import { NAMES } from "./modules.js";

const ICONS = {
  Dashboard: Shield, Communications: MessageSquare, Bulletins: Megaphone, IncidentMap: MapPin, AideStations: Radio, Frequencies: Zap, Operators: Users, Assignments: ClipboardList, ResourceRequests: PackageSearch,
  Races: Flag, BibTracker: Hash, BibWatch: Timer, EventReport: FileText, EventSchedule: CalendarClock, Discussion: MessageSquare, ConOps: BookOpen, Documents: FolderOpen,
  BulkEntry: Rows3, PaperForms: Printer, Review: GitCompareArrows, OfflineStation: RadioTower, StationUpdates: Send, StationStatus: Wifi, Events: CalendarDays, NetControl: ListChecks, Configuration: SlidersHorizontal,
  VolunteerMobile: Smartphone, APIInterface: Terminal, Landing: Info, DataEditor: Table2,
};
/** page: [name, icon] */
export const PAGES = Object.fromEntries(Object.entries(NAMES).map(([page, name]) => [page, [name, ICONS[page]]]));
export const ADMIN_PAGES = ["Configuration"];
/** Nothing to do here without a connection. One that is open already stays as it is, so that nothing typed is lost. */
export const ONLINE_PAGES = ["BibWatch", "BulkEntry", "Review", "StationUpdates", "StationStatus", "EventReport", "Events", "DataEditor", "Configuration", "APIInterface"];
/** This one goes even when it is open: with old times it would call participants late who checked in elsewhere long ago. */
export const TIMING_PAGE = "BibWatch";

const section = (key, label, ...items) => ({ key, label, items });
// the first keys are from before the sections were renamed, so that a layout that was saved then still finds them
export const DEFAULT_SECTIONS = [
  section("Station Ops", "Station Ops", "VolunteerMobile", "BibTracker", "ResourceRequests", "Communications", "Bulletins", "OfflineStation", "PaperForms"),
  section("Station Relay", "Net Control", "Dashboard", "NetControl", "BulkEntry", "StationUpdates", "StationStatus", "Review", "BibWatch", "EventReport"),
  section("Event Management", "Event Info", "IncidentMap", "Discussion", "EventSchedule", "Documents", "ConOps", "AideStations", "Frequencies", "Operators", "Assignments", "Races"),
  section("ECS Management", "ECS Management", "Events", "DataEditor", "Configuration", "APIInterface", "Landing"),
];

/** Sections as the sidebar draws them. */
export const withPages = (sections) => sections.map((g) => ({ ...g, items: g.items.map((page) => ({ page, label: PAGES[page][0], icon: PAGES[page][1] })) }));
