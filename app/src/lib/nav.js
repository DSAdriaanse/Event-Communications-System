// Every page in the sidebar, and the sections it has when nothing was changed.
import { BookOpen, CalendarClock, CalendarDays, ClipboardList, FileText, Flag, FolderOpen, GitCompareArrows, Hash, Info, ListChecks, MapPin, MessageSquare, PackageSearch, Printer, Radio, RadioTower, Rows3, Send, Shield, SlidersHorizontal, Smartphone, Terminal, Timer, Users, Zap } from "lucide-react";

export const PAGES = {
  Dashboard: ["Dashboard", Shield], Communications: ["Communications Log", MessageSquare], IncidentMap: ["Event Map", MapPin], AideStations: ["Positions", Radio],
  Frequencies: ["Frequencies", Zap], Operators: ["Operators", Users], Assignments: ["Assignments", ClipboardList], ResourceRequests: ["Resource Requests", PackageSearch],
  Races: ["Races", Flag], BibTracker: ["Bib Tracker", Hash], BibWatch: ["Race Timing", Timer], EventReport: ["Event Report", FileText], EventSchedule: ["Event Schedule", CalendarClock],
  Discussion: ["Briefing", MessageSquare], ConOps: ["ConOps", BookOpen], Documents: ["Documents", FolderOpen],
  BulkEntry: ["Bulk Entry", Rows3], PaperForms: ["Paper Forms", Printer], Review: ["Review", GitCompareArrows], OfflineStation: ["Offline Station", RadioTower], StationUpdates: ["Station Updates", Send],
  Events: ["Events", CalendarDays], NetControl: ["NCO Task Assistant", ListChecks], Configuration: ["ECS Configuration", SlidersHorizontal],
  VolunteerMobile: ["Mobile Entry", Smartphone], APIInterface: ["API Interface", Terminal], Landing: ["About", Info],
};
export const ADMIN_PAGES = ["Configuration"];
/** Nothing to do here without a connection. One that is open already stays as it is, so that nothing typed is lost. */
export const ONLINE_PAGES = ["BibWatch", "BulkEntry", "Review", "StationUpdates", "EventReport", "Events", "Configuration", "APIInterface", "IssueBulletin"];
/** This one goes even when it is open: with old times it would call runners late who checked in elsewhere long ago. */
export const TIMING_PAGE = "BibWatch";

const section = (label, ...items) => ({ key: label, label, items });
export const DEFAULT_SECTIONS = [
  section("Event Management", "Dashboard", "Communications", "IncidentMap", "AideStations", "Frequencies", "Operators", "Assignments", "ResourceRequests", "Races", "BibTracker", "BibWatch", "EventReport", "EventSchedule", "Discussion", "ConOps", "Documents"),
  section("Station Relay", "BulkEntry", "Review", "StationUpdates", "OfflineStation", "PaperForms"),
  section("ECS Management", "Events", "NetControl", "Configuration"),
  section("Additional Tools", "VolunteerMobile", "APIInterface", "Landing"),
];

/** Sections as the sidebar draws them. */
export const withPages = (sections) => sections.map((g) => ({ ...g, items: g.items.map((page) => ({ page, label: PAGES[page][0], icon: PAGES[page][1] })) }));
