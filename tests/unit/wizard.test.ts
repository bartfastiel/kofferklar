import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Trip } from '../../src/data/types.ts';
import { cleanAnswers, draftOf, isEmpty, newDraft, parseDraft, resolveStep, setKind, setNights, setPick, steps, titleOf } from '../../src/steps.ts';

const trip = (extra: Partial<Trip> = {}): Trip => ({ id: 't1', title: 'Norwegen', answers: { kind: 'urlaub', nights: 7, pick: { travel: ['flug'] } }, checked: {}, skipped: {}, created: 0, ...extra });

test('the accommodation is asked only with a night', () => {
  assert.deepEqual(steps({ kind: 'urlaub', nights: 1, pick: {} }), ['kind', 'nights', 'travel', 'dest', 'weather', 'activities', 'stay', 'people', 'done']);
  assert.ok(!steps({ kind: 'ausflug', nights: 0, pick: {} }).includes('stay'));
});

test('a screen that is not asked gives way to the next one; unknown ones start at the beginning', () => {
  const day = { kind: 'ausflug', nights: 0, pick: {} };
  assert.equal(resolveStep(day, 'stay'), 'people');
  assert.equal(resolveStep(day, 'weather'), 'weather');
  assert.equal(resolveStep(day, 'gibtsnicht'), 'kind');
  assert.equal(resolveStep(day, undefined), 'kind');
});

test('a business trip means working and a day trip no night – until chosen by hand; changing the kind takes it back', () => {
  const d = newDraft();
  setKind(d, 'dienstreise');
  assert.deepEqual(d.answers.pick.activities, ['arbeit']);
  setKind(d, 'ausflug');
  assert.equal(d.answers.pick.activities, undefined);
  assert.equal(d.answers.nights, 0);
  setKind(d, 'urlaub');
  assert.equal(d.answers.nights, 1);

  setNights(d, 7);
  setPick(d, 'activities', ['angeln']);
  setKind(d, 'ausflug');
  assert.equal(d.answers.nights, 7, 'nights chosen by hand stay');
  setKind(d, 'dienstreise');
  assert.deepEqual(d.answers.pick.activities, ['angeln'], 'activities chosen by hand stay');
});

test('an existing trip keeps its nights when it becomes a day trip', () => {
  const d = draftOf(trip());
  setKind(d, 'ausflug');
  assert.equal(d.answers.nights, 7);
});

test('saving keeps only asked questions and real choices', () => {
  const a = cleanAnswers({ kind: 'ausflug', nights: 0, pick: { stay: ['hotel'], travel: [], dest: ['eu'] } });
  assert.deepEqual(a, { kind: 'ausflug', nights: 0, pick: { dest: ['eu'] } });
  assert.equal(cleanAnswers({ kind: 'urlaub', nights: 99, pick: {} }).nights, 60);
});

test('the title follows the answers until typed; an emptied title falls back to them', () => {
  const d = newDraft();
  setKind(d, 'urlaub');
  setNights(d, 7);
  assert.equal(titleOf(d), 'Urlaub · 7 Nächte');
  d.title = 'Norwegen';
  d.titleTouched = true;
  assert.equal(titleOf(d), 'Norwegen');
  d.title = '  ';
  assert.equal(titleOf(d), 'Urlaub · 7 Nächte');
  assert.equal(draftOf(trip()).titleTouched, true);
  assert.equal(draftOf(trip({ title: 'Urlaub · 7 Nächte' })).titleTouched, false);
});

test('drafts: empty ones are not worth resuming, damaged ones are ignored', () => {
  assert.ok(isEmpty(newDraft()));
  const d = newDraft();
  setKind(d, 'besuch');
  assert.ok(!isEmpty(d));
  assert.equal(parseDraft(null), undefined);
  assert.equal(parseDraft({ answers: { kind: 1 } }), undefined);
  assert.deepEqual(parseDraft(JSON.parse(JSON.stringify(d))), d);
  assert.equal(parseDraft({ ...d, start: 'morgen' })!.start, '');
});
