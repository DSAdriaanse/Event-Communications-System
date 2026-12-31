// Settings of this ECS as a whole that every page needs, also before signing in: names, logo and the sections of the sidebar.
// Set by admins under ECS Configuration. The last answer is kept on the device, so a page does not start with the wrong name.
import { useEffect, useState } from "react";
import { db } from "@/api/ecs";
import { onResync } from "@/api/live";
import { pb } from "@/api/pb";

export const DEFAULT_BRANDING = { short: "SWCRS", org: "Southwest Community Radio System", app: "Event Communications System", app_short: "ECS", tagline: "Integrated communications management tool for events: operators, stations, frequencies, and real-time traffic.", area: "AZ / NM", logo: "" };
const KEY = "ecs_site", watchers = new Set();
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const clean = (v) => ({ branding: { ...DEFAULT_BRANDING, ...(v?.branding || {}) }, sidebar: Array.isArray(v?.sidebar) ? v.sidebar : null, lists: Array.isArray(v?.lists) ? v.lists : [] });
let site = clean(read());

function apply(next) {
  if (JSON.stringify(next) === JSON.stringify(site) && document.title) { show(); return; }
  site = next;
  try { localStorage.setItem(KEY, JSON.stringify(site)); } catch { /* private mode or full */ }
  show();
  watchers.forEach((f) => f());
}

function show() {
  const { short, app_short, app, logo } = site.branding;
  document.title = `${short} ${app_short}`.trim() || app || "ECS";
  document.querySelector("meta[name=apple-mobile-web-app-title]")?.setAttribute("content", document.title);      // the name under the icon on an iPhone
  document.querySelector("link[rel=icon]")?.setAttribute("href", logo || "/icon.svg");
}

export async function loadSite() {
  try { const r = await fetch("/api/ecs/site", { cache: "no-store" }); if (r.ok) apply(clean(await r.json())); } catch { /* no connection: keep the last one */ }
}
export function startSite() { show(); loadSite(); onResync(loadSite); }

export function useSite() {
  const [v, setV] = useState(site);
  useEffect(() => { const f = () => setV(site); watchers.add(f); f(); return () => { watchers.delete(f); }; }, []);
  return v;
}

const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** "SWCRS Event Communications System" for the printed forms, ready for HTML. */
export const suite = () => `${site.branding.short} ${site.branding.app}`.trim().replace(/[&<>"']/g, (c) => MAP[c]);

const NONE = [];
/** The names in one of the lists an admin can edit: see pb_hooks/lib/lists.js. */
export const useList = (key) => useSite().lists.find((l) => l.key === key)?.items || NONE;

/** Admins. items: [{ name, was }]; a changed name is changed in every record too. */
export async function saveList(key, items) {
  await pb.send("/api/ecs/lists", { method: "POST", body: { key, items } });
  await loadSite();
}

/** Save one of them. value: object or list, null = back to the default. */
export async function saveSite(key, value) {
  const rec = (await db.appConfig.filter({ key }))[0], text = value === null ? "" : JSON.stringify(value);
  if (rec) await db.appConfig.update(rec.id, { value: text }); else await db.appConfig.create({ key, value: text });
  await loadSite();
}
