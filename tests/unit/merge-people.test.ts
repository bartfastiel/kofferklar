import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeTrips, stamp } from '../../src/data/merge.ts';
import type { Trip } from '../../src/data/types.ts';

const base: Trip = { id: 't', title: 'Trip', answers: { kind: '', nights: 0, pick: {} }, people: ['mum'], checked: { 'brush@mum': true }, skipped: {}, created: 0 };
const go = (t: Trip, people: string[] | undefined, now: number): Trip => stamp(t, { ...t, people }, now);
const both = (a: Trip, b: Trip): string[][] => [mergeTrips(a, b), mergeTrips(b, a)].map((m) => [...(m.people || [])].sort());

test('two devices add different people at the same time: both come along', () => {
  for (const p of both(go(base, ['mum', 'sam'], 10), go(base, ['mum', 'kim'], 20))) assert.deepEqual(p, ['kim', 'mum', 'sam']);
});

test('the first people on a list, added on two devices, stay as well', () => {
  const none = { ...base, people: undefined };
  for (const p of both(go(none, ['sam'], 10), go(none, ['kim'], 20))) assert.deepEqual(p, ['kim', 'sam']);
});

test('one device removes a person, another adds one: both count, ticks of the removed person stay', () => {
  const a = go(base, [], 10);
  const b = go(base, ['mum', 'kim'], 20);
  for (const p of both(a, b)) assert.deepEqual(p, ['kim']);
  assert.deepEqual(mergeTrips(a, b).checked, base.checked);
});

test('the same person: the later change wins; a device of the previous version still replaces the whole list', () => {
  const added = go(base, ['mum', 'sam'], 10);
  for (const p of both(go(added, ['mum'], 30), go(added, ['mum', 'sam', 'kim'], 20))) assert.deepEqual(p, ['kim', 'mum']);
  const old: Trip = { ...added, people: ['mum'], touched: { ...added.touched, '.people': 40 } };
  for (const p of both(added, old)) assert.deepEqual(p, ['mum']);
});
