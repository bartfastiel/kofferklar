// Items, trips and people in memory and every change to them (mirrored to IndexedDB, synced by src/sync.ts). A change is applied
// to the copy in memory as it was written; only a sync reads everything again (reload).
import { newByName, parseList, seedId } from './data/listformat.ts';
import { SEED } from './data/seed.ts';
import { allRaw, loadAll, newId, put, remove, type DataSet, type Entry } from './data/store.ts';
import { mergeTrips, stamp } from './data/merge.ts';
import type { Answers, Item, Person, Trip } from './data/types.ts';
import { currentMode, hasPulled, syncNow } from './sync.ts';

let data: DataSet = { items: [], trips: [], people: [] };

const byCreated = (a: Person, b: Person): number => a.created - b.created;

/** open trips first, the newest on top */
const order = (a: Trip, b: Trip): number => Number(!!a.done) - Number(!!b.done) || b.created - a.created;

/** counts the beginning and the end of every change, and how many are being written */
let changes = 0;
let writing = 0;

async function change<T>(write: () => Promise<T>, apply: (result: T) => void): Promise<void> {
  changes++;
  writing++;
  try {
    apply(await write());
  } finally {
    changes++;
    writing--;
  }
}

/** reads everything again. What was read while a change was made is already out of date: then once more */
export async function reload(): Promise<void> {
  for (;;) {
    const at = changes;
    const next = await loadAll();
    if (writing || at !== changes) continue;
    next.trips.sort(order);
    next.people.sort(byCreated);
    data = next;
    return;
  }
}

/** takes over records as they were written */
function keep(written: Entry[]): void {
  const items = new Map(data.items.map((i) => [i.id, i]));
  const trips = new Map(data.trips.map((t) => [t.id, t]));
  const people = new Map(data.people.map((p) => [p.id, p]));
  for (const { store, value: r } of written) {
    if (store === 'items') items.set(r.id, r as Item);
    else if (store === 'people') people.set(r.id, r as Person);
    else {
      // a tap since then is already in memory
      const now = trips.get(r.id);
      trips.set(r.id, now ? { ...mergeTrips(r as Trip, now), updated: r.updated } : (r as Trip));
    }
  }
  data = { items: Array.from(items.values()), trips: Array.from(trips.values()).sort(order), people: Array.from(people.values()).sort(byCreated) };
}

const save = (records: Entry[]): Promise<void> => change(() => put(records), keep);

export const items = (): Item[] => data.items;
export const trips = (): Trip[] => data.trips;
export const people = (): Person[] => data.people;
export const item = (id: string): Item | undefined => data.items.find((i) => i.id === id);
export const trip = (id: string): Trip | undefined => data.trips.find((t) => t.id === id);

/** local mode and previews have no server that seeds: the starter list goes into an empty local database once */
export async function seedLocal(): Promise<void> {
  if (currentMode() === 'server' || (await allRaw('items')).length) return;
  const t = Date.now();
  await put(parseList(SEED).items.map((p) => ({ store: 'items' as const, value: { ...p, id: seedId(p.name), created: t } as Item })));
}

export async function saveItem(i: Item): Promise<void> {
  await save([{ store: 'items', value: i }]);
}

export function newItem(fields: Omit<Item, 'id' | 'created'>): Item {
  return { ...fields, id: newId(), created: Date.now() };
}

export async function deleteItem(id: string): Promise<void> {
  await change(
    () => remove('items', [id]),
    () => (data = { ...data, items: data.items.filter((x) => x.id !== id) }),
  );
}

export async function savePerson(p: Person): Promise<void> {
  await save([{ store: 'people', value: p }]);
}

export async function createPerson(name: string, kid: boolean): Promise<Person> {
  const p: Person = { id: newId(), name, created: Date.now(), ...(kid ? { kid } : {}) };
  await savePerson(p);
  return p;
}

/** lists keep the id; what was typed for this person only becomes shared there (src/plan.ts) */
export async function deletePerson(id: string): Promise<void> {
  await change(
    () => remove('people', [id]),
    () => (data = { ...data, people: data.people.filter((x) => x.id !== id) }),
  );
}

export async function createTrip(title: string, answers: Answers, start?: string): Promise<string> {
  const t: Trip = { id: newId(), title, answers, checked: {}, skipped: {}, created: Date.now() };
  if (start) t.start = start;
  await save([{ store: 'trips', value: t }]);
  return t.id;
}

/** a blank list, named after today; stored with its first entry (addToList) */
export function blankList(): Trip {
  const title = 'Liste vom ' + new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  return { id: newId(), title, free: true, answers: { kind: '', nights: 0, pick: {} }, checked: {}, skipped: {}, created: Date.now() };
}

/** adds entries to a blank list, in this order; `who`: for one person instead of everyone */
export async function addToList(t: Trip, names: string[], who?: string): Promise<void> {
  const base = Date.now();
  const fresh = names.map((name, n) => ({ ...newItem({ name, category: 'Sonstiges', priority: 2, when: [], unless: [], trip: t.id, ...(who ? { who: [who] } : {}) }), created: base + n }));
  await save([...(trip(t.id) ? [] : [{ store: 'trips' as const, value: t }]), ...fresh.map((value) => ({ store: 'items' as const, value }))]);
}

/**
 * Changes a trip, always starting from its latest version – someone else may have changed it since the page was drawn.
 * In memory at once, so a second tap builds on the first one even before that is stored.
 */
export async function changeTrip(start: Trip, change: (t: Trip) => Trip): Promise<void> {
  const before = trip(start.id);
  const t = before ? stamp(before, change(before), Date.now()) : change(start);
  data.trips = data.trips.map((x) => (x.id === t.id ? t : x));
  await save([{ store: 'trips', value: t }]);
}

/** deletes the trip and the items that belonged only to it */
export async function deleteTrip(id: string): Promise<void> {
  const own = data.items.filter((x) => x.trip === id).map((x) => x.id);
  await change(
    // the trip first: if the app is closed in between, its entries are out of sight rather than the list half empty
    () => remove('trips', [id]).then(() => remove('items', own)),
    () => (data = { ...data, items: data.items.filter((x) => own.indexOf(x.id) < 0), trips: data.trips.filter((x) => x.id !== id) }),
  );
}

/** brings deleted records back, later than their tombstones; what somebody else has brought back already stays as it is */
export async function restore(gone: { trip?: Trip; items: Item[] }): Promise<void> {
  const raw = new Map([...(await allRaw('items')), ...(await allRaw('trips'))].map((r) => [r.id, r]));
  const back = [...gone.items.map((value) => ({ store: 'items' as const, value })), ...(gone.trip ? [{ store: 'trips' as const, value: gone.trip }] : [])]
    .filter(({ value }) => !raw.has(value.id) || raw.get(value.id)!.deleted)
    .map(({ store, value }) => ({ store, value: { ...value, updated: Math.max(value.updated || 0, raw.get(value.id)?.updated || 0) } }));
  if (back.length) await save(back);
}

/** adds items whose name is not on the list yet (case-insensitive, a name twice in the text once); returns how many, or
 *  null if this device does not know the list yet */
export async function importItems(list: Omit<Item, 'id' | 'created'>[]): Promise<number | null> {
  // on a device that has just signed in the collection may still be on its way: everything would come in twice
  await syncNow();
  if (!hasPulled()) return null;
  await reload();
  const fresh = newByName(data.items.filter((i) => !i.trip).map((i) => i.name), list);
  if (fresh.length) await save(fresh.map((f) => ({ store: 'items' as const, value: newItem(f) })));
  return fresh.length;
}
