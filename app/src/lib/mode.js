// The mode of this device (lib/modules.js): chosen in the sidebar, at any time, also without a connection.
import { createContext, useContext, useSyncExternalStore } from "react";
import { useAuth } from "@/components/PinGate";
import { useEvent } from "@/components/EventContext";
import { accessOf, MODES } from "@/lib/modules";

const KEY = "ecs_mode", ADMIN = "ecs_admin_view";
const read = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } };
const valid = (v) => (MODES.some((m) => m.id === v) ? v : "");
const watchers = new Set(), tell = () => watchers.forEach((f) => f());
const watch = (f) => { const other = (e) => { if (!e.key || e.key === KEY || e.key === ADMIN) f(); }; watchers.add(f); window.addEventListener("storage", other); return () => { watchers.delete(f); window.removeEventListener("storage", other); }; };

/** The mode of somebody who signed in to an event. */
export const modeNow = () => valid(read(KEY)) || "operator";
export function setMode(mode, isAdmin = false) { write(isAdmin ? ADMIN : KEY, valid(mode)); tell(); }
/** Signed out: the next one starts with the mode of their callsign. */
export function forgetMode() { write(KEY, ""); write(ADMIN, ""); tell(); }

/** "nco" | "operator" | "crew", or "" for an admin who did not choose to look as one of these. */
export function useMode() {
  const { isAdmin } = useAuth(), own = useSyncExternalStore(watch, modeNow), view = useSyncExternalStore(watch, () => valid(read(ADMIN)));
  return isAdmin ? view : own;
}

/** The page that is open (Layout.jsx). */
export const PageContext = createContext("");
/** { access: "off" | "read" | "modify", canEdit, mode } for a page, by default the one that is open. */
export function useAccess(page) {
  const here = useContext(PageContext), { activeEvent } = useEvent(), mode = useMode(), access = accessOf(activeEvent, page || here, mode);
  return { access, canEdit: access === "modify", mode };
}
