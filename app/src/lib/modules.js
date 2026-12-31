// The pages, by the name that people see. The keys are also the addresses, and are what is stored: names can change, keys do not.
export const NAMES = {
  VolunteerMobile: "Mobile Entry", BibTracker: "Bib Entry", ResourceRequests: "Resource Requests", Communications: "Communications Log", OfflineStation: "Data Transmit (radio)", PaperForms: "Paper Forms",
  Dashboard: "Dashboard", NetControl: "NCO Task Assistant", BulkEntry: "Station Data Entry (radio)", StationUpdates: "Station Data Update (radio)", StationStatus: "Station Connectivity", Review: "Data Review", BibWatch: "Timing", EventReport: "Data Export",
  IncidentMap: "Map", Discussion: "Briefing", EventSchedule: "Schedule", Documents: "External Documents", ConOps: "Radio Operations Plan", AideStations: "Positions / Stations", Frequencies: "Radio Frequencies", Operators: "Personnel", Assignments: "Personnel Assignments", Races: "Races",
  Events: "Events", Configuration: "ECS Configuration", APIInterface: "API Interface", Landing: "About",
};
// Modules that can be switched on/off per event. These, and what waits for a decision, have no switch: Events, ECS Configuration, API Interface, About.
export const MODULES = Object.keys(NAMES).filter((p) => !["Review", "Events", "Configuration", "APIInterface", "Landing"].includes(p)).map((page) => ({ page, label: NAMES[page] }));

export const MODULE_LABELS = Object.fromEntries(MODULES.map((m) => [m.page, m.label]));

const SWITCHABLE = new Set(MODULES.map((m) => m.page));

export function disabledModules(event) {
  const v = event?.disabled_modules;
  return Array.isArray(v) ? v : [];
}

/** True unless the event has switched this module off. Non-switchable pages are always enabled. */
export function isModuleEnabled(event, page) {
  // what waits there must not be missed, so it has no switch of its own: it goes with the bibs and the requests
  if (page === "Review") return isModuleEnabled(event, "BibTracker") || isModuleEnabled(event, "ResourceRequests");
  if (!SWITCHABLE.has(page)) return true;
  return !disabledModules(event).includes(page);
}
