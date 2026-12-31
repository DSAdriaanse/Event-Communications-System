// PocketBase client for ECS. The UI is served by PocketBase itself, so the API lives on the same origin.
import PocketBase, { AsyncAuthStore } from 'pocketbase';

const KEY = 'ecs_pb_auth';

const store = new AsyncAuthStore({
  save: async (serialized) => {
    try { sessionStorage.setItem(KEY, serialized); } catch { /* private mode */ }
  },
  clear: async () => {
    try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  },
  initial: (() => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } })(),
});

export const pb = new PocketBase(window.location.origin, store);
pb.autoCancellation(false);
// for the record of changes: everybody on an event shares one login, so the server also gets the callsign set on this device
pb.beforeSend = (url, options) => {
  let me = '';
  try { me = localStorage.getItem('ecs_nco_callsign') || localStorage.getItem('ecs_callsign') || ''; } catch { /* private mode */ }
  me = me.replace(/[^A-Za-z0-9/ -]/g, '').slice(0, 40);
  if (me) options.headers = { ...options.headers, 'X-ECS-Callsign': me };
  return { url, options };
};

/** Server-verified PIN login. mode: "admin" | "event". Returns {role,eventId,eventName}. */
export async function ecsLogin({ mode, eventId, pin }) {
  let res;
  try {
    res = await fetch('/api/ecs/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode, eventId, pin }),
      signal: AbortSignal.timeout(15000),
    });
  } catch { throw Object.assign(new Error('No connection to the server. Signing in needs one.'), { status: 0 }); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.message || `Login failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  pb.authStore.save(body.token, null);
  return body;
}

/** Events visible on the login screens (no PINs, no briefing text). */
export async function fetchPublicEvents() {
  const res = await fetch('/api/ecs/public-events', { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Could not load events (${res.status})`);
  return res.json();
}

export const isSignedIn = () => pb.authStore.isValid;
export const signOut = () => pb.authStore.clear();

export default pb;
