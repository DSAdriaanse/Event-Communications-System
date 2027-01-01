// "Work offline": somebody chooses to do without a connection that keeps coming and going. Nothing is asked of the server and nothing is
// sent, so pages answer at once from the copy on this device and entries wait, just as without any connection. For all tabs of this
// browser, until somebody goes online again or signs out. Has to be loaded before anything else asks the server (main.jsx).
import { useSyncExternalStore } from "react";

const KEY = "ecs_work_offline", SETTLE_MS = 8000;
const read = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
let mode = read() ? "on" : "";                       // "on" | "leaving" (going online, no answer yet) | ""
let timer = null;
const watchers = new Set();
function set(v) { clearTimeout(timer); if (mode === v) return; mode = v; [...watchers].forEach((f) => f()); }

export const worksOffline = () => mode === "on";
export function setWorkOffline(on) {
  try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* private mode: this tab only */ }
  follow(on);
}
function follow(on) {
  if (on === worksOffline()) return;
  set(on ? "on" : "leaving");
  if (!on) timer = setTimeout(settled, SETTLE_MS);
}
/** The server answered, or did not. */
export const settled = () => { if (mode === "leaving") set(""); };
export function onWorkOffline(fn) { watchers.add(fn); return () => { watchers.delete(fn); }; }
export const useWorkOffline = () => useSyncExternalStore(onWorkOffline, () => mode);

window.addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) follow(read()); });

const ask = window.fetch.bind(window);
window.fetch = (input, init) => {
  if (worksOffline()) {
    const url = new URL(typeof input === "string" ? input : input.url || String(input), window.location.href);
    if (url.origin === window.location.origin && url.pathname.startsWith("/api/")) return Promise.reject(new TypeError("Working offline"));
  }
  return ask(input, init);
};
