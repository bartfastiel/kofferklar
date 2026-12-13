// Sync with the own server (only when signed in, never in previews). Local data leads: the app works offline.
// Records go up and down through /api/records (newer change wins, deleting as tombstone).
import { allRaw, applyRemote, getMeta, onLocalChange, setMeta, STORES, useDatabase, wipe } from './data/store.ts';
import type { Author, Base } from './data/types.ts';
import { clearAllDrafts } from './ui/draft.ts';

declare const __PREVIEW__: boolean;

export type Mode = 'server' | 'local' | 'preview';
export type Role = 'owner' | 'editor' | 'reader';
export interface Me {
  user: Author & { role: Role };
}

interface RemoteRecord {
  store: string;
  id: string;
  updated: number;
  deleted: boolean;
  data: unknown;
}

const ME_KEY = 'kofferklar.me';
const LOCAL_USER: Author = { id: 'local', name: 'Ich' };

let mode: Mode = 'local';
let me: Me | null = null;
let running: Promise<number> | null = null;
let timer = 0;
let afterPull: (() => void) | null = null;
let lastError = '';
let lastSync = 0;
/** this device has downloaded the server's records at least once (a new device starts empty) */
let pulled = false;
/** the last sync has sent every change made before it */
let sent = false;
/** signing out: an ended session is no reason to go to the sign-in page before that is decided */
let leaving = false;
/** signed out, the sign-in page is loading: a late sync (the live connection ends, too) would create the database again */
let gone = false;
const statusListeners: (() => void)[] = [];

export const currentMode = () => mode;
export const account = () => me;
export const syncInfo = () => ({ lastError, lastSync });
/** false on a new device until the first download is through: until then the list here is empty, not the real one */
export const hasPulled = () => mode !== 'server' || pulled;

/** a request on weak Wi-Fi fails after this long instead of hanging (and blocking every later sync) */
export const within = (ms: number): { signal?: AbortSignal } => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(ms) } : {});
/** who is writing: the signed-in person, or a placeholder in local mode and previews */
export const author = (): Author => (me ? { id: me.user.id, name: me.user.name } : LOCAL_USER);
/** whether items and trips may be edited here (readers only read) */
export const canEdit = () => mode !== 'server' || !!(me && me.user.role !== 'reader');
export const isOwner = () => mode === 'server' && !!(me && me.user.role === 'owner');

export function onStatus(fn: () => void): void {
  statusListeners.push(fn);
}
const notify = () => statusListeners.forEach((f) => f());

function toLogin(): void {
  if (leaving) return;
  // without a valid session the app must not keep opening offline as the signed-in person
  try {
    localStorage.removeItem(ME_KEY);
  } catch {}
  location.href = '/login/?next=' + encodeURIComponent(location.pathname + location.hash);
}

export async function initSync(onPulled: () => void): Promise<Mode> {
  afterPull = onPulled;
  if (typeof __PREVIEW__ !== 'undefined' && __PREVIEW__) {
    useDatabase(false);
    return (mode = 'preview');
  }
  let res: Response | null = null;
  try {
    // the app opens from local data: on weak Wi-Fi it does not wait long for the server
    res = await fetch('/api/me', { headers: { Accept: 'application/json' }, credentials: 'same-origin', ...within(4000) });
  } catch {
    res = null;
  }
  if (res && res.status === 401) {
    toLogin();
    return (mode = 'local');
  }
  if (res && res.ok && String(res.headers.get('content-type') || '').indexOf('json') >= 0) {
    me = (await res.json()) as Me;
    try {
      localStorage.setItem(ME_KEY, JSON.stringify(me));
    } catch {}
  } else {
    // offline (or no server, e.g. npm run dev): the last known account, otherwise local mode
    try {
      me = JSON.parse(localStorage.getItem(ME_KEY) || 'null') as Me | null;
    } catch {
      me = null;
    }
    if (!me) {
      useDatabase(false);
      return (mode = 'local');
    }
  }
  useDatabase(true);
  mode = 'server';
  // devices synced before the flag existed have a cursor
  pulled = !!(await getMeta<number>('synced')) || ((await getMeta<number>('cursor')) || 0) > 0;
  onLocalChange(() => schedule(200));
  window.addEventListener('online', () => schedule(0));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(0);
  });
  setInterval(() => schedule(0), 2 * 60 * 1000);
  void syncNow();
  return mode;
}

function schedule(ms: number): void {
  if (mode !== 'server') return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), ms);
}

let again = false;

/** waits for the first download, at most this long */
export async function whenPulled(ms: number): Promise<void> {
  if (!hasPulled()) await Promise.race([running || syncNow(), new Promise((resolve) => setTimeout(resolve, ms))]);
}

export function syncNow(): Promise<number> {
  if (mode !== 'server' || gone) return Promise.resolve(0);
  if (running) {
    // a change while a sync runs: run once more afterwards, so nothing waits for the next interval
    again = true;
    return running;
  }
  running = run()
    .catch((err) => {
      lastError = String((err as Error).message || err);
      return 0;
    })
    .finally(() => {
      running = null;
      notify();
      if (again) {
        again = false;
        void syncNow();
      }
    });
  return running;
}

async function run(): Promise<number> {
  sent = false;
  const started = Date.now();
  const lastPush = Math.min((await getMeta<number>('pushed')) || 0, started - 1);
  const changed: RemoteRecord[] = [];
  for (const s of STORES) {
    for (const r of await allRaw<Base>(s)) {
      if ((r.updated || 0) > lastPush) {
        changed.push({ store: s, id: r.id, updated: r.updated || 0, deleted: !!r.deleted, data: r.deleted ? null : r });
      }
    }
  }
  for (let i = 0; i < changed.length; i += 500) {
    const res = await post('/api/records', { records: changed.slice(i, i + 500) });
    if (res.status === 401) return (toLogin(), 0);
    if (!res.ok) throw new Error('Hochladen fehlgeschlagen (' + res.status + ')');
  }
  // this device's clock, not the records' times: those may come from a device whose clock is ahead, and changes made here
  // in the meantime would never be sent
  if (changed.length) await setMeta('pushed', started - 1);
  sent = true;

  let cursor = (await getMeta<number>('cursor')) || 0;
  let applied = 0;
  for (;;) {
    const res = await fetch('/api/records?since=' + cursor, { credentials: 'same-origin', ...within(30000) }).catch(() => null);
    if (!res) throw new Error('offline');
    if (res.status === 401) return (toLogin(), applied);
    if (!res.ok) throw new Error('Abholen fehlgeschlagen (' + res.status + ')');
    const page = (await res.json()) as { records: RemoteRecord[]; cursor: number; more: boolean };
    applied += await applyRemote(page.records);
    cursor = page.cursor;
    await setMeta('cursor', cursor);
    if (!page.more) break;
  }
  if (!pulled) {
    await setMeta('synced', Date.now());
    pulled = true;
  }
  if (applied && afterPull) afterPull();
  lastSync = Date.now();
  lastError = '';
  return applied;
}

export function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...within(30000) }).catch(
    () => new Response(null, { status: 503 }),
  );
}

export async function rename(name: string): Promise<boolean> {
  const res = await post('/api/me', { name });
  if (!res.ok || !me) return false;
  me.user.name = ((await res.json()) as { name: string }).name;
  try {
    localStorage.setItem(ME_KEY, JSON.stringify(me));
  } catch {}
  return true;
}

/** syncs until nothing is under way; whether every change made so far has reached the server */
async function sendAll(): Promise<boolean> {
  while (running) await running;
  await syncNow();
  while (running) await running;
  return sent;
}

/**
 * Signs out and removes the data from this device, the list stays on the server. Changes the server has not got stop it
 * („unsent“); with `force` they stay on the device until the next sign-in. Without a connection the session cannot end.
 */
export async function logout(force = false): Promise<'unsent' | 'offline' | 'done'> {
  leaving = true;
  try {
    const clean = await sendAll();
    if (!clean && !force) return 'unsent';
    gone = true;
    if (!(await post('/api/auth/logout', {})).ok) {
      gone = false;
      return 'offline';
    }
    try {
      localStorage.removeItem(ME_KEY);
    } catch {}
    if (clean) {
      clearAllDrafts();
      await wipe();
    }
    location.href = '/login/';
    return 'done';
  } finally {
    leaving = false;
  }
}
