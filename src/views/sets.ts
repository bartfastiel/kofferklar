// Standard sets for a list: tap „Angeln“, and everything needed for fishing is on it; tap again, and it is gone. A set is
// a tag of the configurator, so sets combine (fishing + flight: no storm lighter) and what was learned is in them. The
// choice is kept in the list's `answers`; the entries are computed from it (src/plan.ts).
import { BASE, KINDS, QUESTIONS, tagLabel, type Option } from '../data/questions.ts';
import type { Answers, Trip } from '../data/types.ts';
import { plan, progress, tagsOf } from '../plan.ts';
import { items, people } from '../state.ts';
import { chips } from '../ui/chips.ts';
import { h } from '../ui/dom.ts';

const nightsText = (n: number) => (n === 0 ? 'Ohne Übernachtung' : n === 1 ? '1 Nacht' : n + ' Nächte');

/** the chosen sets, for the button above the list */
export function setNames(a: Answers): string[] {
  const tags = tagsOf(a);
  const chosen = [...KINDS, ...QUESTIONS.flatMap((q) => q.options)].filter((o) => tags.has(o.tag));
  return [...(a.pick.base || []).map(() => BASE.label), ...(a.nights ? [nightsText(a.nights)] : []), ...chosen.map((o) => tagLabel(o.tag))];
}

/** `change` stores a choice; `close` goes back to the entries */
export function setsView(now: () => Trip, change: (c: (a: Answers) => Answers) => Promise<void>, close: () => void): HTMLElement {
  const start = now().answers;
  const used = new Set(items().filter((i) => !i.trip).flatMap((i) => [...i.when.flat(), ...i.unless]));
  /** only sets that make a difference: „Deutschland“ brings nothing along */
  const useful = (q: string, o: Option) =>
    (start.pick[q] || []).indexOf(o.tag) >= 0 || Array.from(tagsOf({ kind: '', nights: 1, pick: { [q]: [o.tag] } })).some((t) => t !== 'nacht' && used.has(t));

  const nights = h('output', { class: 'nights-value', 'aria-live': 'polite' });
  const done = h('button', { type: 'button', class: 'primary wide sets-done', onclick: close });
  const apply = (c: (a: Answers) => Answers) => void change(c).then(update);
  const pick = (id: string) => (sel: string[]) =>
    apply((a) => {
      const next = { ...a.pick, [id]: sel };
      if (!sel.length) delete next[id];
      return { ...a, pick: next };
    });
  const step = (n: number) => apply((a) => ({ ...a, nights: Math.max(0, Math.min(60, a.nights + n)) }));

  const groups = QUESTIONS.map((q) => {
    const options = q.options.filter((o) => useful(q.id, o));
    return { q, options, el: h('section', null, h('h2', { class: 'cat' }, q.title), chips(q.title, options, start.pick[q.id] || [], q.type === 'many', pick(q.id))) };
  }).filter((g) => g.options.length);

  function update(): void {
    const t = now();
    const tags = tagsOf(t.answers);
    nights.textContent = nightsText(t.answers.nights);
    for (const g of groups) g.el.hidden = !!g.q.when && !g.q.when(tags);
    const n = progress(plan(items(), t, people())).total;
    done.textContent = n ? `Fertig · ${n === 1 ? '1 Eintrag' : n + ' Einträge'}` : 'Fertig';
  }
  update();

  return h(
    'div',
    { class: 'sets' },
    h('p', { class: 'muted' }, 'Antippen fügt die passenden Einträge hinzu, nochmal antippen nimmt sie wieder heraus.'),
    chips(BASE.label, [BASE], start.pick.base || [], true, pick('base')),
    h('h2', { class: 'cat' }, 'Übernachtung'),
    h(
      'div',
      { class: 'stepper' },
      h('button', { type: 'button', class: 'round', 'aria-label': 'Eine Nacht weniger', onclick: () => step(-1) }, '−'),
      nights,
      h('button', { type: 'button', class: 'round', 'aria-label': 'Eine Nacht mehr', onclick: () => step(1) }, '+'),
    ),
    h('h2', { class: 'cat' }, 'Art der Reise'),
    chips('Art der Reise', KINDS.filter((o) => start.kind === o.tag || used.has(o.tag)), start.kind ? [start.kind] : [], false, (sel) => apply((a) => ({ ...a, kind: sel[0] || '' }))),
    groups.map((g) => g.el),
    done,
  );
}
