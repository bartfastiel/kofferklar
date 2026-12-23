import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatList, parseList, seedId } from '../../src/data/listformat.ts';
import { SEED } from '../../src/data/seed.ts';
import type { Answers, Item, Person, Trip } from '../../src/data/types.ts';
import { count, defaultTitle, matches, plan, progress, tagsOf } from '../../src/plan.ts';
import { tagLabel } from '../../src/data/questions.ts';

const seed = parseList(SEED);
const items: Item[] = seed.items.map((p) => ({ ...p, id: seedId(p.name), created: 0 }));

function trip(a: Partial<Answers> & { pick?: Record<string, string[]> }, extra: Partial<Trip> = {}): Trip {
  return { id: 't1', title: 'Test', answers: { kind: 'urlaub', nights: 7, pick: {}, ...a }, checked: {}, skipped: {}, created: 0, ...extra };
}

const names = (t: Trip) => plan(items, t).flatMap((s) => s.lines.map((l) => l.item.name));

test('the starter list parses without errors and has unique ids', () => {
  assert.deepEqual(seed.errors, []);
  assert.ok(seed.items.length > 150, String(seed.items.length));
  const ids = items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('tags: nights, abroad, hand luggage implies flight, accommodation only with a night', () => {
  const t = tagsOf({ kind: 'ausflug', nights: 0, pick: { dest: ['eu'], travel: ['handgepaeck'], stay: ['hotel'] } });
  assert.deepEqual([...t].sort(), ['ausflug', 'ausland', 'eu', 'flug', 'handgepaeck']);
  assert.ok(tagsOf({ kind: 'urlaub', nights: 5, pick: {} }).has('lang'));
});

test('an overnight business trip gets toothbrush and laptop, no fishing gear', () => {
  const n = names(trip({ kind: 'dienstreise', nights: 1, pick: { travel: ['bahn'], activities: ['arbeit'] } }));
  for (const x of ['Zahnbürste', 'Zahnpasta', 'Rasierer', 'Laptop mit Netzteil', 'Fahrkarten', 'Hemden', 'Personalausweis']) assert.ok(n.includes(x), x);
  for (const x of ['Köder', 'Reisepass', 'Zelt']) assert.ok(!n.includes(x), x);
});

test('a blank list has only its own entries, not even the things for every trip', () => {
  const own: Item = { id: 'x', name: 'Geschenk', category: 'Sonstiges', priority: 2, when: [], unless: [], trip: 't1', created: 0 };
  const t = trip({ kind: '', nights: 0 }, { free: true });
  assert.deepEqual(plan([...items, own, { ...own, id: 'y', trip: 't2' }], t).flatMap((s) => s.lines.map((l) => l.item.name)), ['Geschenk']);
});

test('a list with standard sets: only what the sets bring, the things for every trip with their own set, typed names once', () => {
  const own: Item = { id: 'x', name: 'köder', category: 'Sonstiges', priority: 2, when: [], unless: [], trip: 't1', created: 0 };
  const list = (pick: Record<string, string[]>) => plan([...items, own], trip({ kind: '', nights: 0, pick }, { free: true })).flatMap((s) => s.lines.map((l) => l.item.name));
  const fishing = list({ activities: ['angeln'] });
  assert.ok(fishing.includes('Haken') && fishing.includes('köder'));
  for (const x of ['Köder', 'Handy', 'Zahnbürste']) assert.ok(!fishing.includes(x), x);
  assert.ok(list({ base: ['immer'] }).includes('Handy'));
});

test('a day of fishing: gear, licence, no toothbrush', () => {
  const n = names(trip({ kind: 'ausflug', nights: 0, pick: { travel: ['auto'], activities: ['angeln'] } }));
  for (const x of ['Köder', 'Haken', 'Angelruten', 'Rollen', 'Knüppel (Fischtöter)', 'Abhakmatte', 'Zange', 'Leatherman', 'Gummistiefel', 'Fischereischein', 'Sturmfeuerzeug']) assert.ok(n.includes(x), x);
  assert.ok(!n.includes('Zahnbürste'));
  assert.ok(!n.includes('Feuerzeug'));
});

test('flying to a fishing holiday abroad: passport, a normal lighter instead of a storm lighter', () => {
  const n = names(trip({ pick: { travel: ['flug', 'handgepaeck'], dest: ['welt'], activities: ['angeln'] } }));
  assert.ok(n.includes('Reisepass'));
  assert.ok(n.includes('Feuerzeug'));
  assert.ok(!n.includes('Sturmfeuerzeug'));
  assert.ok(!n.includes('Leatherman'), 'no knife in hand luggage');
});

test('quantities follow the days and are capped', () => {
  assert.equal(count({ per: 'day', add: 1, max: 8 }, 2), 4);
  assert.equal(count({ per: 'day', add: 1, max: 8 }, 13), 8);
  assert.equal(count({ per: 'day', every: 3, max: 3 }, 1), 1);
  assert.equal(count({ per: 'night' }, 0), 1);
  assert.equal(count(undefined, 10), 1);
});

test('matches reports the reason; unless wins', () => {
  assert.deepEqual(matches({ when: [['angeln'], ['zelt']], unless: [] }, new Set(['zelt'])), ['zelt']);
  assert.equal(matches({ when: [['angeln']], unless: ['flug'] }, new Set(['angeln', 'flug'])), null);
  assert.deepEqual(matches({ when: [], unless: [] }, new Set()), []);
});

test('items of one trip only show there; sorted by priority; progress counts essentials', () => {
  const extra: Item = { id: 'x', name: 'Angelstuhl vom Nachbarn zurückgeben', category: 'Sonstiges', priority: 1, when: [], unless: [], trip: 't1', created: 0 };
  const t = trip({ kind: 'ausflug', nights: 0, pick: { activities: ['angeln'] } }, { checked: { 's-koeder': true }, skipped: { 's-wathose': true } });
  const all = [...items, extra];
  assert.ok(plan(all, t).some((s) => s.lines.some((l) => l.item.id === 'x')));
  assert.ok(!plan(all, { ...t, id: 't2' }).some((s) => s.lines.some((l) => l.item.id === 'x')));
  const fishing = plan(all, t).find((s) => s.category === 'Angeln')!;
  assert.equal(fishing.lines[0].item.priority, 1);
  assert.equal(fishing.lines[fishing.lines.length - 1].item.priority, 3);
  const p = progress(plan(all, t));
  assert.equal(p.done, 1);
  assert.ok(p.missingEssential > 5);
  assert.equal(p.total, plan(all, t).reduce((s, x) => s + x.lines.length, 0) - 1);
});

test('the list format round-trips and reports mistakes', () => {
  assert.deepEqual(parseList(formatList(seed.items)).items, seed.items);
  const r = parseList('# Test\nDing | 4\nAnderes | 1 | gibtsnicht\nNoch | 2 | | | jede Woche\nGut | | angeln+flug | | Nacht /2 +1 max 3 | Hinweis');
  assert.equal(r.errors.length, 3);
  assert.deepEqual(r.items, [{ name: 'Gut', category: 'Test', priority: 2, when: [['angeln', 'flug']], unless: [], qty: { per: 'night', every: 2, add: 1, max: 3 }, note: 'Hinweis' }]);
});

test('default title', () => {
  assert.equal(defaultTitle({ kind: 'urlaub', nights: 7, pick: { activities: ['angeln', 'wandern'] } }, tagLabel), 'Urlaub · 7 Nächte · Angeln, Wandern');
  assert.equal(defaultTitle({ kind: 'dienstreise', nights: 0, pick: { dest: ['eu'] } }, tagLabel), 'Dienstreise · ohne Übernachtung · EU-Ausland');
});

test('the list format: line breaks and bars in names and notes do not become items of their own', () => {
  const odd = { name: 'Kabel | USB', category: 'Elektronik\nneu', priority: 2 as const, when: [], unless: [], note: 'lang\n# kurz\r\nrot | blau' };
  const r = parseList(formatList([odd]));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.items, [{ name: 'Kabel / USB', category: 'Elektronik neu', priority: 2, when: [], unless: [], note: 'lang # kurz rot | blau' }]);
});

const mum: Person = { id: 'mum', name: 'Mama', created: 1 };
const dad: Person = { id: 'dad', name: 'Papa', created: 2 };
const sam: Person = { id: 'sam', name: 'Samuel', kid: true, created: 3 };
const everyone = [mum, dad, sam];
const thing = (id: string, extra: Partial<Item> = {}): Item => ({ id, name: id, category: 'Sonstiges', priority: 2, when: [], unless: [], created: 0, ...extra });
const lines = (list: Item[], t: Trip) => plan(list, t, everyone).flatMap((s) => s.lines).map((l) => l.item.id + ':' + (l.person ? l.person.id : '') + (l.checked ? '!' : '') + (l.skipped ? '-' : '')).sort();

test('people: own things once per person, shared ones once; ticks and skips are per person', () => {
  const list = [thing('brush', { who: ['*'] }), thing('razor', { who: ['dad'] }), thing('belt', { who: ['adults'] }), thing('mud', { who: ['kids'] }), thing('cable'), thing('family', { unless: ['personen'] })];
  const t = trip({}, { people: ['sam', 'mum'], checked: { 'brush@sam': true, brush: true, cable: true }, skipped: { 'belt@mum': true } });
  // dad stays at home, and so does his razor
  assert.deepEqual(lines(list, t), ['belt:mum-', 'brush:mum', 'brush:sam!', 'cable:!', 'mud:sam']);
  assert.deepEqual(progress(plan(list, t, everyone)), { done: 2, total: 4, missingEssential: 0 });
  // without people, or with deleted ones only, the list is as it always was
  for (const people of [undefined, [], ['gone']]) assert.deepEqual(lines(list, { ...t, people }), ['belt:', 'brush:!', 'cable:!', 'family:', 'mud:', 'razor:']);
});

test('people: what is typed for one person hides only their line of a set; nothing typed gets lost', () => {
  const list = [thing('Buch', { who: ['*'] }), thing('t', { name: 'buch', trip: 't1', who: ['sam'] }), thing('u', { trip: 't1', who: ['dad'] })];
  const t = trip({}, { free: true, people: ['sam', 'mum'] });
  t.answers.pick.base = ['immer'];
  assert.deepEqual(lines(list, t), ['Buch:mum', 't:sam', 'u:']);
});

test('the list format keeps for whom something is', () => {
  const p = parseList('Zahnbürste @alle | 1 | nacht\nMatschhose @kinder\nPost @irgendwer');
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.items.map((i) => [i.name, i.who]), [['Zahnbürste', ['*']], ['Matschhose', ['kids']], ['Post @irgendwer', undefined]]);
  assert.deepEqual(parseList(formatList(p.items)).items, p.items);
  assert.match(formatList([{ ...p.items[0], who: ['dad'] }]), /Zahnbürste @alle/);
});
