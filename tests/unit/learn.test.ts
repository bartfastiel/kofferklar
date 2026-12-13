import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item, Trip } from '../../src/data/types.ts';
import { knownItem, learn, type Wish } from '../../src/learn.ts';
import { plan } from '../../src/plan.ts';

const trip: Trip = { id: 't1', title: 'Norwegen', answers: { kind: 'urlaub', nights: 7, pick: { travel: ['flug'], activities: ['angeln'] } }, checked: {}, skipped: {}, created: 0 };
const make = (id: string, name: string, extra: Partial<Item> = {}): Item => ({ id, name, category: 'Angeln', priority: 1, when: [['zelt']], unless: [], created: 0, ...extra });
const wish = (name: string, extra: Partial<Wish> = {}): Wish => ({ name, mode: 'match', group: ['angeln'], unless: [], ...extra });
const fresh = (f: Omit<Item, 'id' | 'created'>): Item => ({ ...f, id: 'new', created: 1 });

/** the names on the list of this trip after storing the result */
function after(items: Item[], w: Wish): { names: string[]; item: Item; items: Item[] } {
  const { item, replaces } = learn(items, trip, w, fresh);
  const next = items.filter((i) => i.id !== item.id && i !== replaces).concat(item);
  return { item, items: next, names: plan(next, trip).flatMap((s) => s.lines.map((l) => l.item.name)) };
}

test('a known item gets one more condition; its priority, category and quantity stay unless chosen by hand', () => {
  const lamp = make('a', 'Stirnlampe', { qty: { per: 'night' } });
  const r = after([lamp], wish(' stirnlampe '));
  assert.deepEqual(r.item, { ...lamp, when: [['zelt'], ['angeln']] });
  assert.deepEqual(r.names, ['Stirnlampe']);
  const chosen = after([lamp], wish('Stirnlampe', { priority: 3, category: 'Elektronik', qty: { per: 'day' } })).item;
  assert.deepEqual([chosen.priority, chosen.category, chosen.qty], [3, 'Elektronik', { per: 'day' }], 'what was chosen by hand is not dropped');
});

test('„nur diesmal“: no second line for what is there already; a known item keeps its conditions', () => {
  const rod = make('a', 'Angelrute', { when: [['angeln']] });
  assert.equal(learn([rod], trip, wish('angelrute', { mode: 'once' }), fresh).item, rod);
  const lighter = make('b', 'Sturmfeuerzeug', { when: [['angeln']], unless: ['flug'], note: 'Benzin' });
  const r = after([lighter], wish('Sturmfeuerzeug', { mode: 'once' }));
  assert.deepEqual(r.names, ['Sturmfeuerzeug']);
  assert.deepEqual(r.items[0], lighter);
  assert.deepEqual([r.item.trip, r.item.priority, r.item.category, r.item.note], ['t1', 1, 'Angeln', 'Benzin']);
  assert.deepEqual(after(r.items, wish('Sturmfeuerzeug', { mode: 'once' })).names, ['Sturmfeuerzeug'], 'entered twice');
});

test('an entry for this trip only is learned later: one line, not two', () => {
  const own = make('o', 'Bissanzeiger', { when: [], trip: 't1' });
  const r = after([own], wish('Bissanzeiger'));
  assert.deepEqual([r.item.id, r.item.trip, r.item.when, r.names], ['o', undefined, [['angeln']], ['Bissanzeiger']]);
  // the collection knows the name, too: the entry of this trip gives way
  const both = after([own, make('k', 'Bissanzeiger')], wish('Bissanzeiger'));
  assert.deepEqual([both.item.id, both.names], ['k', ['Bissanzeiger']]);
  // the same name on another trip has nothing to do with it
  assert.equal(after([make('x', 'Bissanzeiger', { trip: 't2' })], wish('Bissanzeiger')).item.id, 'new');
});

test('what is added for this trip is on its list, whatever was excluded; exceptions only count for „bei passenden Reisen“', () => {
  for (const items of [[], [make('a', 'Messer', { unless: ['flug', 'bahn'] })]]) {
    assert.deepEqual(after(items, wish('Messer', { unless: ['flug', 'kinder'] })).names, ['Messer']);
    const always = after(items, wish('Messer', { mode: 'always', unless: ['kinder'] }));
    assert.deepEqual([always.names, always.item.when, always.item.unless.indexOf('kinder')], [['Messer'], [], -1]);
  }
});

test('a name belongs to one item of the collection', () => {
  const items = [make('a', 'Zahnbürste'), make('b', 'Kamm', { trip: 't1' })];
  assert.equal(knownItem(items, ' ZAHNBÜRSTE')?.id, 'a');
  assert.equal(knownItem(items, 'Zahnbürste', 'a'), undefined);
  assert.equal(knownItem(items, 'Kamm'), undefined);
});
