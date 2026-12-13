import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newByName, parseList, seedId } from '../../src/data/listformat.ts';
import { SEED } from '../../src/data/seed.ts';
import { normalizeItem, normalizeTrip } from '../../src/data/store.ts';
import type { Item, Trip } from '../../src/data/types.ts';
import { plan, progress } from '../../src/plan.ts';

const seed: Item[] = parseList(SEED).items.map((p) => ({ ...p, id: seedId(p.name), created: 0 }));

test('damaged records from the sync are repaired or left out, never break the list', () => {
  const items = [
    { id: 'a', name: 'Ohne Bedingung', category: 'Sonstiges', priority: 2, unless: [], created: 1 },
    { id: 'b', name: 'Kaputt', when: 'angeln', unless: null, priority: 'x', qty: { per: 'woche' }, note: 5 },
    { id: 'c', name: 'Mit leerer Gruppe', when: [5, ['angeln', 7]], unless: ['flug'] },
    { id: 'd', updated: 5 },
    { id: 'e', name: '  ' },
    { id: 'f', deleted: true },
    null,
    'text',
  ]
    .map(normalizeItem)
    .filter((i): i is Item => i !== null);
  assert.deepEqual(items.map((i) => i.id), ['a', 'b', 'c']);
  assert.deepEqual(items[0].when, []);
  assert.deepEqual([items[1].when, items[1].unless, items[1].priority, items[1].category, items[1].qty, items[1].note], [[], [], 2, 'Sonstiges', undefined, undefined]);
  assert.deepEqual(items[2].when, [['angeln']]);

  const trips = [{ id: 't', title: 'Ohne Antworten' }, { id: 'u', answers: { kind: 'urlaub', nights: 'drei', pick: { activities: ['angeln', 3], dest: 'eu' } }, checked: [] }, { id: 'v', deleted: true }]
    .map(normalizeTrip)
    .filter((t): t is Trip => t !== null);
  assert.equal(trips.length, 2);
  assert.deepEqual(trips[0].answers, { kind: '', nights: 1, pick: {} });
  assert.deepEqual(trips[1].answers.pick, { activities: ['angeln'], dest: [] });
  assert.deepEqual(trips[1].checked, {});
  for (const t of trips) {
    const sections = plan([...seed, ...items], t);
    assert.ok(progress(sections).total > 0);
  }
});

test('valid records stay as they are', () => {
  for (const i of seed) assert.deepEqual(normalizeItem(i), i);
  const t: Trip = { id: 't', title: 'Norwegen', answers: { kind: 'urlaub', nights: 7, pick: { activities: ['angeln'] } }, checked: { x: true }, skipped: {}, start: '2026-12-01', created: 3, updated: 4 };
  assert.deepEqual(normalizeTrip(t), t);
});

test('import: known names and names twice in the same text come in once', () => {
  const list = parseList('Zahnbürste | 1\nKöderbox | 1 | angeln\nköderbox  | 2\nNeu | 3').items;
  assert.deepEqual(newByName([' zahnbürste'], list).map((i) => i.name), ['Köderbox', 'Neu']);
});
