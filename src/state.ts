// Items, trips and people in memory and every change to them (mirrored to IndexedDB, synced by src/sync.ts).
import { parseList, seedId } from './data/listformat.ts';
import { SEED } from './data/seed.ts';
import { allRaw, loadAll, newId, put, remove, type DataSet } from './data/store.ts';
import { stamp } from './data/merge.ts';
import type { Answers, Item, Person, Trip } from './data/types.ts';
import { currentMode, syncNow } from './sync.ts';

let data: DataSet = { items: [], trips: [], people: [] };

export async function reload(): Promise<void> {
  data = await loadAll();
  data.trips.sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.created - a.created);
  data.people.sort((a, b) => a.created - b.created);
}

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
  await put([{ store: 'items', value: i }]);
  await reload();
}

export function newItem(fields: Omit<Item, 'id' | 'created'>): Item {
  return { ...fields, id: newId(), created: Date.now() };
}

export async function deleteItem(id: string): Promise<void> {
  await remove('items', id);
  await reload();
}

export async function savePerson(p: Person): Promise<void> {
  await put([{ store: 'people', value: p }]);
  await reload();
}

export async function createPerson(name: string, kid: boolean): Promise<Person> {
  const p: Person = { id: newId(), name, created: Date.now(), ...(kid ? { kid } : {}) };
  await savePerson(p);
  return p;
}

/** lists keep the id; what was typed for this person only becomes shared there (src/plan.ts) */
export async function deletePerson(id: string): Promise<void> {
  await remove('people', id);
  await reload();
}

export async function createTrip(title: string, answers: Answers, start?: string): Promise<string> {
  const t: Trip = { id: newId(), title, answers, checked: {}, skipped: {}, created: Date.now() };
  if (start) t.start = start;
  await put([{ store: 'trips', value: t }]);
  await reload();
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
  await put([...(trip(t.id) ? [] : [{ store: 'trips' as const, value: t }]), ...fresh.map((value) => ({ store: 'items' as const, value }))]);
  await reload();
}

/**
 * Changes a trip, always starting from its latest version – someone else may have changed it since the page was drawn.
 * In memory at once, so a second tap builds on the first one even before that is stored.
 */
export async function changeTrip(start: Trip, change: (t: Trip) => Trip): Promise<void> {
  const before = trip(start.id);
  const t = before ? stamp(before, change(before), Date.now()) : change(start);
  data.trips = data.trips.map((x) => (x.id === t.id ? t : x));
  await put([{ store: 'trips', value: t }]);
  await reload();
}

/** deletes the trip and the items that belonged only to it */
export async function deleteTrip(id: string): Promise<void> {
  for (const i of data.items.filter((x) => x.trip === id)) await remove('items', i.id);
  await remove('trips', id);
  await reload();
}

/** brings deleted records back, later than their tombstones; what somebody else has brought back already stays as it is */
export async function restore(gone: { trip?: Trip; items: Item[] }): Promise<void> {
  const raw = new Map([...(await allRaw('items')), ...(await allRaw('trips'))].map((r) => [r.id, r]));
  const back = [...gone.items.map((value) => ({ store: 'items' as const, value })), ...(gone.trip ? [{ store: 'trips' as const, value: gone.trip }] : [])]
    .filter(({ value }) => !raw.has(value.id) || raw.get(value.id)!.deleted)
    .map(({ store, value }) => ({ store, value: { ...value, updated: Math.max(value.updated || 0, raw.get(value.id)?.updated || 0) } }));
  if (back.length) await put(back);
  await reload();
}

/** adds items whose name is not on the list yet (case-insensitive); returns how many were added */
export async function importItems(list: Omit<Item, 'id' | 'created'>[]): Promise<number> {
  // on a device that has just signed in the collection may still be on its way: everything would come in twice
  await syncNow();
  await reload();
  const known = new Set(data.items.filter((i) => !i.trip).map((i) => i.name.trim().toLowerCase()));
  const fresh = list.filter((i) => !known.has(i.name.trim().toLowerCase()));
  if (fresh.length) await put(fresh.map((f) => ({ store: 'items' as const, value: newItem(f) })));
  await reload();
  return fresh.length;
}
