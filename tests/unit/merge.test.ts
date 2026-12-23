import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeTrips, stamp } from '../../src/data/merge.ts';
import type { Trip } from '../../src/data/types.ts';

const base: Trip = { id: 't', title: 'Bruder', answers: { kind: '', nights: 0, pick: {} }, checked: { old: true }, skipped: {}, created: 0 };
const tick = (t: Trip, id: string, on: boolean, now: number): Trip => {
  const checked = { ...t.checked };
  if (on) checked[id] = true;
  else delete checked[id];
  return stamp(t, { ...t, checked }, now);
};

test('two people tick at the same time: both ticks stay, in either order', () => {
  const a = tick(base, 'a', true, 10);
  const b = tick(base, 'b', true, 20);
  for (const m of [mergeTrips(a, b), mergeTrips(b, a)]) assert.deepEqual(m.checked, { old: true, a: true, b: true });
});

test('the same line: the later change wins, also when it is an untick', () => {
  const on = tick(base, 'a', true, 10);
  const off = tick(on, 'a', false, 30);
  const other = tick(on, 'b', true, 40);
  for (const m of [mergeTrips(off, other), mergeTrips(other, off)]) assert.deepEqual(m.checked, { old: true, b: true });
});

test('a new name survives a tick made elsewhere; finishing and reopening too', () => {
  const named = stamp(base, { ...base, title: 'Mama', done: true }, 10);
  const ticked = tick(base, 'a', true, 20);
  const m = mergeTrips(named, ticked);
  assert.equal(m.title, 'Mama');
  assert.equal(m.done, true);
  assert.ok(m.checked.a);
  assert.equal(mergeTrips(stamp(m, { ...m, done: undefined }, 30), tick(m, 'b', true, 40)).done, undefined);
});

test('a slow clock still overrides what it has seen; nothing new leaves the record untouched; nonsense does not throw', () => {
  const on = tick(base, 'a', true, 1000);
  assert.ok((tick(on, 'a', false, 5).touched as Record<string, number>).a > 1000);
  assert.equal(mergeTrips(base, on), on);
  assert.doesNotThrow(() => mergeTrips({ ...base, touched: 'x', checked: 3 } as unknown as Trip, { ...base, touched: [1], checked: null } as unknown as Trip));
});

test('people on a list and ticks of different persons merge, too', () => {
  const a = stamp(base, { ...base, people: ['mum', 'sam'] }, 10);
  const b = tick(tick(base, 'brush@sam', true, 20), 'brush@mum', true, 21);
  for (const m of [mergeTrips(a, b), mergeTrips(b, a)]) {
    assert.deepEqual(m.people, ['mum', 'sam']);
    assert.deepEqual(m.checked, { old: true, 'brush@sam': true, 'brush@mum': true });
  }
});
