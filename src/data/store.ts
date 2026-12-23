// Local data in IndexedDB – the app works offline; src/sync.ts reconciles with the server.
//
// One database (kofferklar); previews (…/pr-<nr>/) and local mode without a server get databases of their own and
// never sync. Every change sets `updated`; deleting leaves a tombstone ({id, deleted: true}) so other devices learn
// about it.
import { mergeTrips } from './merge.ts';
import type { Answers, Base, Item, Person, Priority, Trip } from './types.ts';

export type StoreName = 'items' | 'trips' | 'people';
export const STORES: StoreName[] = ['items', 'trips', 'people'];
export interface Entry {
  store: StoreName;
  value: Base;
}

let name = 'kofferklar-local';
let dbPromise: Promise<IDBDatabase> | null = null;
const listeners: (() => void)[] = [];

export function previewName(pathname: string): string | null {
  const m = /\/(pr-\d+)\//.exec(pathname);
  return m ? 'kofferklar-preview-' + m[1] : null;
}

/** selects the database; must be called before any other access */
export function useDatabase(server: boolean): void {
  const next = previewName(location.pathname) || (server ? 'kofferklar' : 'kofferklar-local');
  if (next === name && dbPromise) return;
  if (dbPromise) void dbPromise.then((db) => db.close());
  name = next;
  dbPromise = null;
}

/** removes the local database (signing out on a shared device) */
export async function wipe(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

export function onLocalChange(fn: () => void): void {
  listeners.push(fn);
}

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 2);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        // the older app skipped records of a store it did not know: fetch everything once more
        if (e.oldVersion === 1) (req.transaction as IDBTransaction).objectStore('meta').delete('cursor');
      };
      req.onsuccess = () => {
        // a newer app in another tab must not wait for this one
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Kofferklar ist noch in einem anderen Tab offen. Bitte dort schließen und hier neu laden.'));
    });
  }
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function allRaw<T extends Base>(store: StoreName): Promise<T[]> {
  const db = await open();
  return request(db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>);
}

/**
 * Writes records in one transaction; each gets a fresh `updated`. A trip is merged with what is stored at that moment:
 * a sync or a second window may have changed it since it was read. Returns the records as written.
 */
export async function put(items: Entry[]): Promise<Entry[]> {
  const db = await open();
  const stores = items.map((i) => i.store).filter((s, i, a) => a.indexOf(s) === i);
  const tx = db.transaction(stores, 'readwrite');
  const t = Date.now();
  const written: Entry[] = [];
  const write = (store: StoreName, value: Base, seen: number) => {
    // later than the version it is based on, even if this clock is slow
    const v: Base = { ...value, updated: Math.max(t, seen + 1) };
    delete v.deleted;
    tx.objectStore(store).put(v);
    written.push({ store, value: v });
  };
  for (const { store, value } of items) {
    const seen = value.updated || 0;
    if (store !== 'trips') {
      write(store, value, seen);
      continue;
    }
    const get = tx.objectStore(store).get(value.id) as IDBRequest<Base | undefined>;
    get.onsuccess = () => {
      const old = get.result;
      write(store, old && !old.deleted ? mergeTrips(old as Trip, value as Trip) : value, Math.max(seen, (old && old.updated) || 0));
    };
  }
  await done(tx);
  listeners.forEach((f) => f());
  return written;
}

/** deletes records in one transaction, all or none */
export async function remove(store: StoreName, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const id of ids) {
    const get = os.get(id) as IDBRequest<Base | undefined>;
    get.onsuccess = () => os.put({ id, updated: Math.max(Date.now(), ((get.result && get.result.updated) || 0) + 1), deleted: true });
  }
  await done(tx);
  listeners.forEach((f) => f());
}

/** stores what came from the server; returns how many records are different from before */
export async function applyRemote(records: { store: string; id: string; updated: number; deleted: boolean; data: unknown }[]): Promise<number> {
  const db = await open();
  const tx = db.transaction(STORES, 'readwrite');
  let count = 0;
  for (const r of records) {
    if (STORES.indexOf(r.store as StoreName) < 0) continue;
    const os = tx.objectStore(r.store);
    const local = (await request(os.get(r.id))) as Base | undefined;
    const localLater = !!local && (local.updated || 0) > r.updated;
    let next: Base = r.deleted ? { id: r.id, updated: r.updated, deleted: true } : { ...(r.data as object), id: r.id, updated: r.updated };
    if (local && r.store === 'trips' && !r.deleted && !local.deleted) {
      next = localLater ? mergeTrips(next as Trip, local as Trip) : { ...mergeTrips(local as Trip, next as Trip), updated: r.updated };
    } else if (localLater) continue;
    if (JSON.stringify(next) === JSON.stringify(local)) continue;
    os.put(next);
    count++;
  }
  await done(tx);
  return count;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return request(db.transaction('meta').objectStore('meta').get(key) as IDBRequest<T | undefined>);
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await open();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put(value, key);
  await done(tx);
}

export interface DataSet {
  items: Item[];
  trips: Trip[];
  people: Person[];
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * A record from the sync may be damaged or come from another version: what is missing is filled in, so one bad record
 * never breaks the app. Without a name the item cannot be shown and is left out; a broken condition means „always“
 * (rather too many entries than too few). Tombstones give null.
 */
export function normalizeItem(r: unknown): Item | null {
  if (!isObj(r) || r.deleted || typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null;
  const it = { ...r } as unknown as Item;
  const p = Number(r.priority);
  it.category = typeof r.category === 'string' && r.category.trim() ? r.category : 'Sonstiges';
  it.priority = (p === 1 || p === 3 ? p : 2) as Priority;
  it.when = Array.isArray(r.when) ? r.when.filter((g) => Array.isArray(g)).map(strings) : [];
  it.unless = strings(r.unless);
  if (!isObj(r.qty) || (r.qty.per !== 'day' && r.qty.per !== 'night')) delete it.qty;
  if (typeof r.note !== 'string') delete it.note;
  if (typeof r.trip !== 'string') delete it.trip;
  if (r.who !== undefined) it.who = strings(r.who);
  it.created = Number(r.created) || 0;
  return it;
}

/** like normalizeItem: a trip always has answers with a kind, nights and picks, and maps of what is packed and skipped */
export function normalizeTrip(r: unknown): Trip | null {
  if (!isObj(r) || r.deleted || typeof r.id !== 'string') return null;
  const a = isObj(r.answers) ? r.answers : {};
  const pick: Record<string, string[]> = {};
  if (isObj(a.pick)) for (const k of Object.keys(a.pick)) pick[k] = strings(a.pick[k]);
  const nights = Number(a.nights);
  const t = { ...r } as unknown as Trip;
  t.title = typeof r.title === 'string' && r.title.trim() ? r.title : 'Reise';
  t.answers = { ...a, kind: typeof a.kind === 'string' ? a.kind : '', nights: Number.isFinite(nights) && nights >= 0 ? nights : 1, pick } as Answers;
  t.checked = (isObj(r.checked) ? r.checked : {}) as Trip['checked'];
  t.skipped = (isObj(r.skipped) ? r.skipped : {}) as Trip['skipped'];
  if (typeof r.start !== 'string') delete t.start;
  if (!isObj(r.touched)) delete t.touched;
  if (r.people !== undefined) t.people = strings(r.people);
  t.created = Number(r.created) || 0;
  return t;
}

/** like normalizeItem: a person needs a name to be shown */
export function normalizePerson(r: unknown): Person | null {
  if (!isObj(r) || r.deleted || typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null;
  return { ...r, created: Number(r.created) || 0 } as unknown as Person;
}

export async function loadAll(): Promise<DataSet> {
  const db = await open();
  const tx = db.transaction(STORES, 'readonly');
  const get = <T>(store: StoreName, fix: (r: unknown) => T | null) =>
    request(tx.objectStore(store).getAll() as IDBRequest<unknown[]>).then((rows) => rows.map(fix).filter((r): r is T => r !== null));
  const [items, trips, people] = await Promise.all([get('items', normalizeItem), get('trips', normalizeTrip), get('people', normalizePerson)]);
  return { items, trips, people };
}

export const newId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
};
