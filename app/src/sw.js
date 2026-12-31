// Lets ECS open on a device without a connection. Built into /sw.js by vite.config.js, which fills in the two values below.
// It keeps the program files only: nothing from the server's data goes through here (see lib/phone.js for what a phone takes along).
// Every release has its own set of files. A new one is stored completely before the old one is removed.
const VERSION = "__VERSION__", FILES = __FILES__;
const CACHE = `ecs-app-${VERSION}`, WAIT_MS = 4000;

async function store() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async (f) => {
    const r = await fetch(f, { cache: "reload" });
    // the server answers with the start page for a file it does not have, and so do hotspots
    const html = (r.headers.get("content-type") || "").includes("text/html");
    if (!r.ok || html !== (f === "/")) throw new Error(`${f} is not there`);
    await cache.put(f, r);
  }));
}
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(store().catch(async (err) => { await caches.delete(CACHE); throw err; })); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("ecs-app-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const saved = (path) => caches.open(CACHE).then((c) => c.match(path));

// A page: from the server, so that a new release shows at once. The stored one when there is no answer, or none in time.
async function page(request) {
  // ask the server, not the browser's own cache, which would go on showing the old release
  const net = fetch(request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (r.status >= 500) throw new Error("server"); return r; });
  const late = new Promise((ok) => setTimeout(ok, WAIT_MS)).then(() => saved("/"));
  try { return (await Promise.race([net, late])) || await net; } catch (err) { const r = await saved("/"); if (r) return r; throw err; }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || /^\/(api|_)(\/|$)/.test(url.pathname)) return;
  if (e.request.mode === "navigate") e.respondWith(page(e.request));
  else if (FILES.includes(url.pathname)) e.respondWith(saved(url.pathname).then((r) => r || fetch(e.request)));
});
