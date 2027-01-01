// Keeps live updates honest.
//
// PocketBase does not replay what happened while a browser was disconnected, so after every reconnect (or a
// phone waking up) each page has to fetch again. Everything subscribed through db.<collection>.subscribe()
// is registered here and gets a { type: 'resync' } event when that is needed.
//
// It also checks the session once a minute: a token that was cancelled (PIN changed) or has expired signs the
// browser out instead of leaving it on an empty page, and a valid one is renewed, so nobody is signed out
// in the middle of an event that runs longer than the token's 72 hours.
import { useEffect, useState } from 'react';
import pb from './pb';
import { onWorkOffline, settled, worksOffline } from './workOffline';

const RETRY_MS = 3000;
const CHECK_MS = 60 * 1000;
const RENEW_BELOW_S = 71 * 3600;     // tokens last 72 h; renew once one is over an hour old
const ASLEEP_MS = 30 * 1000;

const resyncers = new Set();
const watchers = new Set();
const downs = new Set();
let started = false;
let live = navigator.onLine !== false && !worksOffline();                     // false while the live connection is down or the server does not answer
let feed = true, answers = live;     // the two halves of it
let soon = null;
const BEAT_MS = 15 * 1000, BEAT_WAIT_MS = 8 * 1000;

function setLive(v) { feed = v; update(); }

function update() {
  const v = feed && answers;
  if (live === v) return;
  live = v;
  if (v) settled();
  watchers.forEach((f) => f(v));
}

/** Every page fetches again. */
export function resync() {
  resyncers.forEach((f) => { try { f(); } catch (err) { console.error(err); } });
}

// A phone that walks out of range, or a dead link further on, can leave the live connection looking fine for minutes. So ask.
async function beat() {
  let ok = false;
  try { ok = (await fetch('/api/ecs/health', { cache: 'no-store', signal: AbortSignal.timeout(BEAT_WAIT_MS) })).ok; } catch { /* no answer */ }
  if (!ok) { clearTimeout(soon); soon = setTimeout(beat, RETRY_MS); }
  if (!ok) settled();
  // The SDK gives up when it could not connect at the first try, as when somebody goes online again too early. Not while connect() below is
  // still trying: a connection that nobody listens to yet would never count as one.
  else if (!feed && !pb.realtime.eventSource && !pb.realtime.reconnectAttempts && pb.realtime.subscriptions.PB_CONNECT?.length) pb.realtime.initConnect();
  if (ok === answers) return;
  answers = ok;
  const was = live;
  update();
  if (!ok) fell();
  if (!was && live) { resync(); checkSession(); }
}

const fell = () => { [...downs].forEach((f) => f()); downs.clear(); };
/** The server does not answer at all. (Live updates alone can be down while it does.) */
export const serverDown = () => !answers;
/** Call fn once, when the server stops answering. Returns a function that takes it back. */
export function onDown(fn) { downs.add(fn); return () => { downs.delete(fn); }; }

function onConnect() {
  const missed = !live;
  answers = true;
  setLive(true);
  if (missed) { resync(); checkSession(); }
}

// The SDK reconnects by itself once it has been connected, but gives up when the very first attempt fails.
function connect() {
  pb.realtime.subscribe('PB_CONNECT', onConnect).catch(() => {
    setLive(false);
    pb.realtime.unsubscribe('PB_CONNECT').catch(() => {});
    setTimeout(connect, RETRY_MS);
  });
}

function payload(token) {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; }
}
const userId = (token) => (token ? payload(token).id : '') || '';

/** Ask the server whether this session is still good. Network trouble never signs anybody out. */
export async function checkSession() {
  const token = pb.authStore.token;
  if (!token) return;
  let res;
  try {
    res = await fetch('/api/collections/ecs_users/auth-refresh', { method: 'POST', headers: { authorization: token } });
  } catch { return; }
  if (pb.authStore.token !== token) return;        // signed out or in again meanwhile
  if (res.status === 401 || res.status === 403) { pb.authStore.clear(); return; }
  if (!res.ok) return;
  try {
    if (payload(token).exp - Date.now() / 1000 < RENEW_BELOW_S) {
      const body = await res.json();
      if (body?.token && pb.authStore.token === token) pb.authStore.save(body.token, null);
    }
  } catch { /* keep the current token */ }
}

// No live connection either while somebody chose to work offline. The SDK opens one from several places, all through here.
const open = pb.realtime.initConnect.bind(pb.realtime);
pb.realtime.initConnect = () => { if (!worksOffline()) open(); };
let chosen = worksOffline();
function choose() {
  if (chosen === worksOffline()) return;
  chosen = worksOffline();
  if (chosen) { pb.realtime.disconnect(); feed = false; answers = false; update(); fell(); return; }
  beat();
  pb.realtime.initConnect();
}

function start() {
  if (started) return;
  started = true;
  onWorkOffline(choose);
  pb.realtime.onDisconnect = (topics) => { if (topics.length) setLive(false); };
  connect();
  // The server ties a live connection to whoever opened it and refuses anybody else, so signing in or out
  // needs a new one. (SDK 0.30 does this itself; drop this block when upgrading.)
  let who = userId(pb.authStore.token);
  pb.authStore.onChange((token) => {
    const now = userId(token);
    if (now === who) return;                       // a renewed token for the same session
    who = now;
    pb.realtime.initConnect();
  });
  setInterval(checkSession, CHECK_MS);
  setInterval(beat, BEAT_MS);
  beat();                                          // a link can be dead from the start
  window.addEventListener('offline', () => { answers = false; update(); fell(); });
  window.addEventListener('online', beat);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > ASLEEP_MS) { resync(); checkSession(); }
  });
}

/** Call fn whenever events may have been missed. Returns an unsubscribe function. */
export function onResync(fn) {
  start();
  resyncers.add(fn);
  return () => { resyncers.delete(fn); };
}

/** Call fn(live) when the connection is lost or back. */
export function onLive(fn) { watchers.add(fn); return () => { watchers.delete(fn); }; }

/** true while live updates work, false while the connection is down. */
export function useLive() {
  const [v, setV] = useState(live);
  useEffect(() => { watchers.add(setV); setV(live); return () => { watchers.delete(setV); }; }, []);
  return v;
}

/** true once the connection has been down for a while, or from the start when the device itself says so. Not for blips. */
export function useOffline() {
  const on = useLive();
  const [off, setOff] = useState(!live);
  useEffect(() => {
    if (on) { setOff(false); return; }
    if (worksOffline()) { setOff(true); return; }
    const t = setTimeout(() => setOff(true), 2500);
    return () => clearTimeout(t);
  }, [on]);
  return off;
}
