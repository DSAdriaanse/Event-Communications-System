// ECS data layer over PocketBase.
//   db.<collection>.list(sort, limit) / filter(query, sort, limit) / get(id) / create / update / delete / subscribe(cb)
//   callFunction(name, params)  -> POST /api/functions/<name>
// Records are returned as plain objects with ISO "T...Z" timestamps.
import { complete, countsOf, isEdited, partsOf, renumber, toFile } from '@/lib/transfer';
import pb from './pb';
import { onResync, serverDown } from './live';
import { isNetRow } from '@/lib/netRows';
import { countCopy, fromCopy, untilDown } from './copy';

const COLLECTIONS = {
  events: 'events',
  aideStations: 'aide_stations',
  frequencies: 'frequencies',
  operators: 'operators',
  assignments: 'assignments',
  eventLogs: 'event_logs',
  resourceRequests: 'resource_requests',
  participants: 'participants',
  participantStatusUpdates: 'participant_status_updates',
  eventDocuments: 'event_documents',
  bulletins: 'bulletins',
  bulletinAcks: 'bulletin_acks',
  appConfig: 'app_config',
  eventOverlays: 'event_overlays',
  races: 'races',
  raceStops: 'race_stops',
  ncoTasks: 'nco_tasks',
  changes: 'changes',
  relayForms: 'relay_forms',
  reviews: 'reviews',
  stationUpdates: 'station_updates',
  backupCopies: 'backup_copies',
};

// the order from the Positions and Frequencies pages, wherever a page does not ask for another one
const SORT = { aide_stations: 'sort_order,station_id', frequencies: 'sort_order,name', operators: 'callsign' };

const PB_DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const SERVER_FIELDS = ['collectionId', 'collectionName', 'expand', 'from_net', 'waiting'];        // the last two: lib/netRows.js, lib/waitingRows.js
const READONLY_ON_WRITE = ['id', 'created_date', 'updated_date', 'created_by', 'has_pin', 'value_hint', ...SERVER_FIELDS];

/** PocketBase returns "YYYY-MM-DD HH:MM:SS.mmmZ"; the UI expects ISO "T". */
function norm(rec) {
  if (!rec) return rec;
  const out = {};
  for (const [k, v] of Object.entries(rec)) {
    if (SERVER_FIELDS.includes(k)) continue;
    out[k] = typeof v === 'string' && PB_DATE.test(v) ? v.replace(' ', 'T') : v;
  }
  return out;
}

function cleanBody(data, creating, col) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (READONLY_ON_WRITE.includes(k) && !(creating && k === 'id' && v)) continue;
    out[k] = v === undefined ? null : v;
  }
  // an event's PIN is hidden on the server and is set through a field of its own (admins only)
  if (col === 'events' && 'pin' in out) { out.new_pin = out.pin; delete out.pin; }
  return out;
}

function buildFilter(query) {
  const parts = [];
  const params = {};
  Object.entries(query || {}).forEach(([k, v], i) => {
    if (v === undefined) return;
    parts.push(`${k} = {:p${i}}`);
    params[`p${i}`] = v;
  });
  return pb.filter(parts.join(' && '), params);
}

// The page that is open is only to read in this mode (Layout.jsx). Its buttons are hidden, and this is for the one that was forgotten.
// What people enter (lib/outbox.js) never comes through here: it is always taken.
let reading = false;         // false | true | 'copy': an event on the backup server
export const setReading = (on) => { reading = on; };
function mayEdit(quiet) {
  if (!reading) return;
  if (!quiet) window.dispatchEvent(new CustomEvent('ecs-not-saved', { detail: reading === 'copy' ? 'copy' : 'read' }));
  throw Object.assign(new Error(reading === 'copy' ? 'This event is a copy from the main server. It can only be read here.' : 'This page is read only in your mode. Switch the mode in the sidebar to change it.'), { status: 0 });
}

/**
 * A change to what others also change does not wait for a connection: it is refused, and said so on every page (LiveStatus.jsx).
 * quiet: the caller says so itself. A dead link can hang for minutes, so give up after a while.
 */
async function online(send, quiet, id, col) {
  if (!['events', 'nco_tasks'].includes(col)) mayEdit(quiet);          // a text that is still being saved, and task alerts, go on on every page
  // heard by radio, or still waiting on this device: not a record of the server, so there is nothing to change yet
  if (isNetRow(id)) { if (!quiet) window.dispatchEvent(new CustomEvent('ecs-not-saved')); throw Object.assign(new Error('This is not on the server yet. Go online to change it.'), { status: 0 }); }
  try { return await send({ signal: AbortSignal.timeout(20000) }); }
  catch (err) {
    if (err?.status) throw err;
    const e = Object.assign(new Error('No connection to the server.'), { status: 0 });
    if (!quiet) window.dispatchEvent(new CustomEvent('ecs-not-saved'));
    throw e;
  }
}

/** Ask the server. When it does not answer, take what is kept on this device (api/copy.js), if that has it. */
async function readOr(ask, local) {
  let kept;
  if (serverDown() && (kept = await local()) !== undefined) return kept;
  const [down, stop] = untilDown();
  try { return await Promise.race([ask(), down]); }
  catch (err) {
    if (!err?.status && (kept = await local()) !== undefined) return kept;
    throw err;
  } finally { stop(); }
}

/** Straight from the server, never from this device. */
export async function fetchRows(col, query, sort, limit, fields) {
  const opts = { sort: sort || SORT[col], filter: buildFilter(query) || undefined, ...(fields ? { fields } : {}) };
  const rows = limit ? (await pb.collection(col).getList(1, limit, { ...opts, skipTotal: true })).items : await pb.collection(col).getFullList({ ...opts, batch: 500 });
  return rows.map(norm);
}

function entity(name) {
  const col = COLLECTIONS[name];
  const c = () => pb.collection(col);

  const fetchList = (query, sort, limit) => readOr(() => fetchRows(col, query, sort, Number(limit) || 0), () => fromCopy(col, query, sort || SORT[col], limit));

  return {
    list: (sort, limit) => fetchList({}, sort, limit),
    filter: (query, sort, limit) => fetchList(query, sort, limit),
    /** Number of matching records, without downloading them. */
    count: (query) => readOr(async () => (await c().getList(1, 1, { filter: buildFilter(query), fields: 'id' })).totalItems, () => countCopy(col, query)),
    get: (id) => readOr(async () => norm(await c().getOne(id)), async () => (await fromCopy(col, { id }))?.[0]),
    create: async (data) => norm(await online((o) => c().create(cleanBody(data, true, col), o), false, '', col)),
    update: async (id, data, { quiet } = {}) => norm(await online((o) => c().update(id, cleanBody(data, false, col), o), quiet, id, col)),
    delete: async (id) => { await online((o) => c().delete(id, o), false, id, col); return { success: true }; },
    /**
     * Realtime: returns an unsubscribe function synchronously. callback({type, id, data}).
     * type is create | update | delete, or "resync" (no id, no data) when changes may have been missed: fetch again.
     */
    subscribe(callback) {
      const offFeed = listen(col, (e) => callback({ type: e.action, id: e.record?.id, data: norm(e.record) }));
      const offResync = onResync(() => callback({ type: 'resync', id: null, data: null }));
      return () => { offFeed(); offResync(); };
    },
  };
}

// One live feed per collection, shared by everything that listens to it. The SDK (0.29) can lose a listener that is added in the
// same moment as the last one for that collection is removed, which is what happens when one page makes way for another.
// So the feed is only given up after nobody has listened for a while.
const feeds = {};
const KEEP_MS = 10000;

function listen(col, fn) {
  const feed = (feeds[col] ||= { listeners: new Set(), open: false, timer: null });
  clearTimeout(feed.timer);
  const own = (e) => fn(e);                          // the same function may listen twice
  feed.listeners.add(own);
  if (!feed.open) {
    feed.open = true;
    pb.collection(col).subscribe('*', (e) => {
      [...feed.listeners].forEach((f) => { try { f(e); } catch (err) { console.error(err); } });
    }).catch((err) => console.warn('realtime subscribe failed', err));      // stays registered: api/live.js connects again
  }
  return () => {
    feed.listeners.delete(own);
    clearTimeout(feed.timer);
    feed.timer = setTimeout(() => {
      if (feed.listeners.size) return;
      feed.open = false;
      pb.collection(col).unsubscribe('*').catch(() => {});
    }, KEEP_MS);
  };
}

export const db = new Proxy({}, {
  get(target, name) {
    if (typeof name !== 'string' || !COLLECTIONS[name]) return undefined;
    return (target[name] ||= entity(name));
  },
});

/** Call a server function (POST /api/functions/<name>). Resolves to { data, status }; rejects with err.response on HTTP errors. */
export async function callFunction(fn, params) {
  const res = await fetch(`/api/functions/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(pb.authStore.token ? { authorization: pb.authStore.token } : {}) },
    body: JSON.stringify(params || {}),
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
    err.response = { status: res.status, data };
    throw err;
  }
  return { data, status: res.status };
}

/** Replace a race's whole course. Resolves to the saved stops; rejects with a readable message. */
export async function saveCourse(raceId, stops) {
  mayEdit(true);
  const res = await fetch('/api/ecs/course', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: pb.authStore.token },
    body: JSON.stringify({ raceId, stops }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message || `Could not save the course (${res.status})`);
  return body.stops;
}

async function post(path, body, failed) {
  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: pb.authStore.token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
    });
  } catch { throw new Error('No connection to the server.'); }
  const out = await res.json().catch(() => null);
  // Not from ECS, which always answers in JSON: the sign-in page of a hotspot, whether it says 200, 403 or 404. That is no connection.
  if (!out) throw new Error('No connection to the server.');
  if (!res.ok) throw Object.assign(new Error(out.message || `${failed} (${res.status})`), { status: res.status, row: out.row });
  return out;
}

/**
 * "Bib 42 is in at Freeman": { eventId, bib, type, stationId, at, comment, callsign, clientId }. The server adds the bib if
 * it is new and works out visit, location and status. Sending the same clientId again does not record it twice.
 */
export const recordSighting = (entry) => post('/api/ecs/sighting', entry, 'Could not save the entry');

/** What net control found out about a bib: { eventId, participantId, status, comment, until, mile, at, callsign, clientId }. */
export const recordCheck = (entry) => post('/api/ecs/check', entry, 'Could not save the check');

/** A request, log message, note or finished NCO task that may have waited on this device: see lib/outbox.js and pb_hooks/lib/entries.js. */
export const recordEntry = (entry) => post('/api/ecs/entry', entry, 'Could not save the entry');

/** Somebody took back an entry of this device that may have reached the server without its answer: { eventId, clientId, kind }. */
export const takeBackEntry = (entry) => post('/api/ecs/take-back', entry, 'Could not take it back');

/** One list that was read over the radio, saved as a whole. Resolves to { code, summary } or { received }: that sheet was entered before. */
export const saveRelayForm = async (form) => { mayEdit(true); return post('/api/ecs/relay-form', form, 'Could not save the form'); };

/** Whether a request marked as a possible double is the same as the other one. */
export const reconcileRequest = async (id, same) => { mayEdit(true); return post('/api/ecs/reconcile', { id, same }, 'Could not save it'); };

const getReviews = async (eventId, more = '') => {
  const res = await fetch(`/api/ecs/reviews?eventId=${encodeURIComponent(eventId)}${more}`, { headers: { authorization: pb.authStore.token }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!res) throw new Error('No connection to the server.');
  if (!res.ok) throw new Error(`Could not load the reviews (${res.status})`);
  return res.json();
};
/** Entries that do not agree: { open, odd, doubles, done }. See pb_hooks/lib/review.js. */
export const loadReviews = (eventId) => getReviews(eventId);
export const countReviews = async (eventId) => (await getReviews(eventId, '&count=1')).count;
/** decision: "mine" (net control's version) | "theirs" | "both". Resolves to { already } when somebody was first. */
export const decideReview = async (id, decision) => { mayEdit(true); return post('/api/ecs/review', { id, decision }, 'Could not save it'); };

/** An update for a station without internet: { eventId, stationId, base, state, lines, callsign }. Resolves to { number, at }. */
export const makeStationUpdate = async (update) => { mayEdit(true); return post('/api/ecs/station-update', update, 'Could not make the update'); };

/** { prefix } for the sheet codes of this device at a station: { eventId, stationId, device }. */
export const fetchPrefix = (who) => post('/api/ecs/relay-prefix', who, 'Could not get a code');

/** This device is connected at a station: { eventId, stationId, callsign, drops }. */
export const stationHere = (at) => post('/api/ecs/station-here', at, 'Could not report');
/** { now, stations: { id: { seen, by, radio } } }: see lib/stationLink.js */
export async function stationLinks(eventId) {
  const res = await fetch(`/api/ecs/station-links?eventId=${encodeURIComponent(eventId)}`, { headers: { authorization: pb.authStore.token }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Could not load the stations (${res.status})`);
  return res.json();
}

/** { stations: { id: time the server last got a bib entry from there }, catchingUp: [text] } */
export async function stationReports(eventId) {
  const res = await fetch(`/api/ecs/station-reports?eventId=${encodeURIComponent(eventId)}`, { headers: { authorization: pb.authStore.token } });
  if (!res.ok) throw new Error(`Could not load the stations (${res.status})`);
  return res.json();
}

/** A table of the Event Data Editor: all of it or nothing (server: lib/datatable.js). */
export const saveDataTable = async (body) => { mayEdit(true); return post('/api/ecs/data-table', body, 'Could not save the table'); };
/** Numbers about the whole event, for the Dashboard (server: lib/stats.js). */
export const eventStats = (eventId) => ask(`/api/ecs/event-stats?eventId=${encodeURIComponent(eventId)}`);

/** A questioned entry is right after all. Resolves to the entry with its visit. */
export const acceptSighting = async (eventId, id) => { mayEdit(true); return post('/api/ecs/accept-sighting', { eventId, id }, 'Could not accept the entry'); };

/** One record out of several with the same bib, keeping all their sightings. */
export const mergeBib = async (eventId, bib) => { mayEdit(true); return post('/api/ecs/merge-bib', { eventId, bib }, 'Could not merge the bib'); };

/** The key that makes an event's report links work without a login. */
export async function fetchReportKey(eventId) {
  const res = await fetch(`/api/ecs/report-key?eventId=${encodeURIComponent(eventId)}`, { headers: { authorization: pb.authStore.token } });
  if (!res.ok) throw new Error(`Could not load the report key (${res.status})`);
  return (await res.json()).key;
}

/** Admin-only server routes (/api/ecs/admin/...). Resolves to the parsed JSON; rejects with a readable message. */
export async function adminRequest(method, path) {
  const res = await fetch(`/api/ecs/admin/${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(pb.authStore.token ? { authorization: pb.authStore.token } : {}) },
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) throw new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
  return data;
}

// ---------------------------------------------------------------- e-mail and text messages (lib/notify.js, admins)

export const notifySettings = () => ask('/api/ecs/notify');
export const saveNotifySettings = (v) => ask('/api/ecs/notify', v);
export const alertSettings = (eventId) => ask(`/api/ecs/alerts?eventId=${encodeURIComponent(eventId)}`);
export const sendTestMessage = (channel, to) => ask('/api/ecs/notify/test', { channel, to });

// ---------------------------------------------------------------- a whole event as a file (lib/transfer.js)

async function ask(path, body) {
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), authorization: pb.authStore.token }, body: body ? JSON.stringify(body) : undefined })
    .catch(() => { throw new Error('No connection to the server.'); });
  const v = await res.json().catch(() => null);
  if (!res.ok) throw new Error(v?.message || `The server answered ${res.status}.`);
  return v;
}

/** Everything in an event. told(text) says how far it is. What points at something is fetched before it, so that during an event nothing is there without what it points at. */
export async function exportEvent(eventId, told = () => {}) {
  const head = await ask(`/api/ecs/export?eventId=${eventId}`), records = {};
  for (const c of [...head.collections].reverse()) {
    records[c] = [];
    for (let after = ''; ;) {
      told(`${c.replace(/_/g, ' ')}${records[c].length ? ` ${records[c].length}` : ''}`);
      const { rows, next } = await ask(`/api/ecs/export?eventId=${eventId}&collection=${c}&after=${after}`);
      records[c].push(...rows);
      if (!next) break;
      after = next;
    }
  }
  return toFile(head, records);
}

/** Bring a file in (admins): as an event of its own, or in place of all that is in an event. Resolves to { eventId, counts }. */
export async function importEvent(file, { replace = '', name = '' } = {}, told = () => {}) {
  const { importId, taken } = await ask('/api/ecs/import/start', { eventId: file.event.id });
  // the ids stay where they can, so that a phone that still has entries from this event does not send them in a second time
  const same = replace ? replace === file.event.id : !taken;
  const f = complete(same ? file : renumber(complete(file), replace)), parts = partsOf(f, Object.keys(file.records));
  for (let n = 0; n < parts.length; n++) { told(`${Math.round((n / parts.length) * 100)}%`); await ask('/api/ecs/import/part', { importId, n, data: parts[n] }); }
  told('saving');
  return ask('/api/ecs/import/finish', { importId, parts: parts.length, event: { ...f.event, ...(name ? { name } : {}) }, lists: f.lists, counts: countsOf(f), replace, edited: isEdited(file) });
}

/** The report with everything (server: lib/everything.js), as a page. */
export async function everythingReport(eventId) {
  const res = await fetch(`/api/ecs/everything?eventId=${eventId}`, { headers: { authorization: pb.authStore.token } }).catch(() => { throw new Error('No connection to the server.'); });
  if (!res.ok) throw new Error(`The server could not make the report (${res.status}).`);
  return res.text();
}

/** The key of the event's AI connector (admins), "" when it is off. on: true makes a new one, false turns it off. */
export const aiKey = async (eventId, on) => (await (on === undefined ? ask(`/api/ecs/ai-key?eventId=${eventId}`) : ask('/api/ecs/ai-key', { eventId, on }))).key;

// ---------------------------------------------------------------- the backup server (server: lib/backup.js). Admins only
/** { now, main, source, round, copies } */
export const backupStatus = () => ask('/api/ecs/backup/status');
/** "key" { on } -> { key }. "source" { on, url, key, every } and "run" { allow } -> the status */
export const changeBackup = (what, body) => ask(`/api/ecs/backup/${what}`, body);
/** One of the copies that are kept, as an event file. */
export const backupCopyFile = async (id) => { const { head, records } = await ask(`/api/ecs/backup/older?id=${id}`); return toFile(head, records); };
/** Net control goes on with this event on the backup server: { eventId, by, take }. */
export const goLocal = (body) => ask('/api/ecs/backup/local', body);
/** For everybody on the event. On the main server: { state: "" | "local" | "quiet", since }. On the backup server: { up: since when the main server answers, clock: seconds that this server is ahead } */
export const netState = (eventId) => ask(`/api/ecs/backup/net?eventId=${eventId}`);
/** Bring net control's work back to the main server: { eventId, by, go, answers }. Without go only what would happen. -> { done, added, changed, deleted, joined, review, asks } */
export const goBack = (body) => ask('/api/ecs/backup/back', body);
/** What it is doing now: { step: "" | "prepare" | "files" | "send" | "confirm" | "copy", n, of } */
export const goBackStep = (eventId) => ask(`/api/ecs/backup/step?eventId=${eventId}`);
/** For Station Connectivity: { now, main, self, servers } (server: lib/backup.js servers) */
export const backupServers = (eventId) => ask(`/api/ecs/backup/servers?eventId=${eventId}`);
