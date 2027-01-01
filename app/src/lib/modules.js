// The pages, by the name that people see. The keys are also the addresses, and are what is stored: names can change, keys do not.
export const NAMES = {
  VolunteerMobile: "Mobile Entry", BibTracker: "Bib Entry", ResourceRequests: "Resource Requests", Communications: "Communications Log", Bulletins: "Bulletins", OfflineStation: "Data Exchange (radio)", PaperForms: "Paper Forms",
  Dashboard: "Dashboard", NetControl: "NCO Task Assistant", BulkEntry: "Station Data Entry (radio)", StationUpdates: "Station Data Update (radio)", StationStatus: "Station Connectivity", Review: "Data Review", BibWatch: "Timing", EventReport: "Data Export",
  IncidentMap: "Map", Discussion: "Briefing", EventSchedule: "Schedule", Documents: "External Documents", ConOps: "Radio Operations Plan", AideStations: "Positions / Stations", Frequencies: "Radio Frequencies", Operators: "Personnel", Assignments: "Personnel Assignments", Races: "Races",
  Events: "Events", DataEditor: "Event Data Editor", Configuration: "ECS Configuration", APIInterface: "API Interface", Landing: "About",
};
// Who is using ECS: for whom the pages are arranged. This is not security: everybody on an event is trusted, and can change it at any time.
export const MODES = [{ id: "nco", label: "Net Control" }, { id: "operator", label: "Station Operator" }, { id: "crew", label: "Station Crew" }];
export const LEVELS = ["off", "read", "modify"];
export const modeName = (id) => MODES.find((m) => m.id === id)?.label || "Admin";
/** An event on the backup server that can only be read: net control does not work on it there (server: lib/backup.js). */
export const isCopy = (event) => !!event?.copy && !event.copy.local;

/** How an event starts: [Net Control, Station Operator, Station Crew]. An admin changes it per event. */
const STANDARD = {
  VolunteerMobile: "modify modify modify", BibTracker: "modify modify modify", ResourceRequests: "modify modify modify", Communications: "modify modify off", Bulletins: "modify read read", OfflineStation: "modify modify off", PaperForms: "modify read off",
  Dashboard: "modify read off", NetControl: "modify off off", BulkEntry: "modify off off", StationUpdates: "modify off off", StationStatus: "modify read off", Review: "modify off off", BibWatch: "modify read off", EventReport: "modify off off",
  IncidentMap: "modify read read", Discussion: "modify read read", EventSchedule: "modify read read", Documents: "modify read read", ConOps: "modify read off", AideStations: "modify read read", Frequencies: "modify read off", Operators: "modify read off", Assignments: "modify read off", Races: "modify read off",
};
/** The pages in that table. The others are Events, Event Data Editor, ECS Configuration, API Interface and About. */
export const MODULES = Object.keys(STANDARD).map((page) => ({ page, label: NAMES[page] }));
export const MODULE_LABELS = Object.fromEntries(MODULES.map((m) => [m.page, m.label]));
export const STANDARD_ACCESS = Object.fromEntries(Object.entries(STANDARD).map(([page, x]) => [page, Object.fromEntries(MODES.map((m, i) => [m.id, x.split(" ")[i]]))]));
/** On these pages there is nothing to change, so "read" is the same as "modify". */
export const VIEW_ONLY = ["Dashboard", "StationStatus", "PaperForms", "EventReport", "Documents"];

/** On these there is nothing to read without entering it, so there is only off and modify. */
export const ENTRY_ONLY = ["VolunteerMobile", "OfflineStation", "BulkEntry", "StationUpdates"];

/** { page: { nco, operator, crew } } of an event. disabled_modules is from before there were modes: off for everybody. */
export function accessTable(event) {
  const own = event?.module_access || {}, gone = Array.isArray(event?.disabled_modules) ? event.disabled_modules : [];
  return Object.fromEntries(MODULES.map(({ page }) => [page, Object.fromEntries(MODES.map((m) => {
    const v = own[page]?.[m.id];
    return [m.id, LEVELS.includes(v) ? v : gone.includes(page) ? "off" : STANDARD_ACCESS[page][m.id]];
  }))]));
}
/** What this mode does with a page: "off" | "read" | "modify". mode "": an admin, who has everything. */
export function accessOf(event, page, mode) {
  if (isCopy(event) && page === "BibMobile") return "off";
  if (isCopy(event) && STANDARD_ACCESS[page]) return ENTRY_ONLY.includes(page) || (mode && accessTable(event)[page][mode] === "off") ? "off" : "read";     // on the backup server
  if (page === "DataEditor") return isCopy(event) || (mode && mode !== "nco") ? "off" : "modify";          // its tables also follow the pages they are from
  if (!mode) return "modify";
  if (!STANDARD_ACCESS[page]) return mode === "crew" && ["Events", "APIInterface"].includes(page) ? "off" : "modify";
  return accessTable(event)[page][mode];
}
/** What to store for a table: nothing when it is the standard one. disabled_modules: what is off for everybody. */
export function storeTable(table) {
  const same = MODULES.every(({ page }) => MODES.every((m) => table[page][m.id] === STANDARD_ACCESS[page][m.id]));
  return { module_access: same ? null : table, disabled_modules: MODULES.map((m) => m.page).filter((page) => MODES.every((m) => table[page][m.id] === "off")) };
}
/** The first mode that can change this page (or at least open it), to offer it from another one. "" when there is none. */
export const modeFor = (event, page, level) => MODES.find((m) => accessOf(event, page, m.id) === "modify")?.id || (level === "open" && MODES.find((m) => accessOf(event, page, m.id) !== "off")?.id) || "";
/** False when nobody has this page in this event. */
export const isModuleEnabled = (event, page) => !STANDARD_ACCESS[page] || MODES.some((m) => accessOf(event, page, m.id) !== "off");
