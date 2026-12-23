import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeTrips, stamp } from '../../src/data/merge.ts';
import type { Trip } from '../../src/data/types.ts';

test('two devices change different answers: both changes stay', () => {
  const base: Trip = { id: 't', title: 'T', answers: { kind: '', nights: 1, pick: { weather: ['rain'] } }, checked: {}, skipped: {}, created: 0 };
  const a = stamp(base, { ...base, answers: { ...base.answers, nights: 5 } }, 10);
  const b = stamp(base, { ...base, answers: { ...base.answers, pick: { travel: ['train'] } } }, 20);
  for (const m of [mergeTrips(a, b), mergeTrips(b, a)]) assert.deepEqual(m.answers, { kind: '', nights: 5, pick: { travel: ['train'] } });
});
