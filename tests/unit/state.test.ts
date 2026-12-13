// The copy in memory and the database under fast taps, a sync in between and a second window. Runs the real state and
// store modules on a tiny IndexedDB stand-in whose answers can be held back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Trip } from '../../src/data/types.ts';
import { fakeIndexedDB, hold } from './fake-idb.ts';

Object.assign(globalThis, { indexedDB: fakeIndexedDB, location: { pathname: '/' } });
const store = await import('../../src/data/store.ts');
const state = await import('../../src/state.ts');

const answers = { kind: 'urlaub', nights: 1, pick: {} };
const tick = (id: string) => (t: Trip): Trip => ({ ...t, checked: { ...t.checked, [id]: true } });
const stored = async (id: string) => (await store.allRaw<Trip>('trips')).find((t) => t.id === id) as Trip;

test('a tap while the app is reading from the database is not lost, nor is the next one', async () => {
  const id = await state.createTrip('Schnell', answers);
  const t = state.trip(id) as Trip;
  // a sync re-reads everything; its answer is already on the way when the first tap comes
  const release = hold();
  const reading = state.reload();
  await release.reached;
  const first = state.changeTrip(t, tick('a'));
  release.go();
  await reading;
  assert.deepEqual(state.trip(id)?.checked, { a: true });
  await Promise.all([first, state.changeTrip(t, tick('b'))]);
  assert.deepEqual(state.trip(id)?.checked, { a: true, b: true });
  assert.deepEqual((await stored(id)).checked, { a: true, b: true });
});

test('a second window or a sync changed the stored trip: saving keeps both ticks', async () => {
  const id = await state.createTrip('Zwei Fenster', answers);
  const t = await stored(id);
  // written past the copy in memory, as another window or the sync does
  await store.applyRemote([{ store: 'trips', id, updated: (t.updated || 0) + 5, deleted: false, data: { ...t, checked: { x: true }, touched: { x: (t.updated || 0) + 5 } } }]);
  await state.changeTrip(t, tick('a'));
  assert.deepEqual((await stored(id)).checked, { x: true, a: true });
  assert.deepEqual(state.trip(id)?.checked, { x: true, a: true });
});
