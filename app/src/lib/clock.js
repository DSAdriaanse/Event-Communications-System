// The time, from the server. A phone or laptop with a wrong clock still shows and records the right time.
// Kept on the device: one that is opened again without a connection still knows how far its clock is off.
const KEY = "ecs_clock";
const known = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
let offset = known();   // server minus this device, in ms
let lastSync = 0;

async function sync() {
  lastSync = Date.now();
  try {
    const t0 = Date.now();
    const res = await fetch("/api/health", { cache: "no-store" });
    const t1 = Date.now(), server = Date.parse(res.headers.get("date"));
    if (Number.isNaN(server) || t1 - t0 > 5000) return;
    const off = server + 500 - (t0 + t1) / 2;    // the header has whole seconds
    offset = Math.abs(off) < 2000 ? 0 : off;
    try { localStorage.setItem(KEY, String(offset)); } catch { /* private mode: until it is closed */ }
  } catch { /* no connection: keep the last known difference */ }
}

let started = false;
/** Keep in step with the server: now, every ten minutes, and when the device wakes up or comes back online. */
export function startClock() {
  if (started) return;
  started = true;
  sync();
  setInterval(sync, 10 * 60 * 1000);
  const again = () => { if (document.visibilityState === "visible" && Date.now() - lastSync > 30000) sync(); };
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
}

export const now = () => new Date(Date.now() + offset);
/** How far this device's clock is off, in minutes (0 if it is right). */
export const minutesOff = () => Math.round(-offset / 60000);
