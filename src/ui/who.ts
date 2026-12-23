// For whom something is packed (Item.who): shared, each person, adults, children, or certain people.
import type { Item, Person } from '../data/types.ts';
import { chips } from './chips.ts';
import { clear, h } from './dom.ts';

const GROUPS = [
  { tag: '', label: 'Gemeinsam' },
  { tag: '*', label: 'Jede Person' },
  { tag: 'adults', label: 'Erwachsene' },
  { tag: 'kids', label: 'Kinder' },
];
const isGroup = (t: string) => GROUPS.some((g) => g.tag === t);

/** a group stands alone, people add up; nothing chosen is „Gemeinsam“ */
export function whoChips(selected: string[], people: Person[], onChange: (who: string[]) => void): HTMLElement {
  const box = h('div', { class: 'who' });
  const options = [...GROUPS, ...people.map((p) => ({ tag: p.id, label: p.name }))];
  // someone deleted since has no chip: do not carry the id along unseen
  let cur = selected.filter((t) => options.some((o) => o.tag === t));
  if (!cur.length) cur = [''];
  const render = () => {
    clear(box);
    box.append(
      chips('Für wen?', options, cur, true, (sel) => {
        const added = sel.find((x) => cur.indexOf(x) < 0);
        cur = added === undefined ? sel : isGroup(added) ? [added] : sel.filter((x) => !isGroup(x));
        if (!cur.length) cur = [''];
        render();
        onChange(cur.filter(Boolean));
      }),
    );
  };
  render();
  return box;
}

/** „je Person“, „je Kind“, „nur Samuel“; empty for shared things */
export function describeWho(i: Pick<Item, 'who'>, people: Person[]): string {
  const who = i.who || [];
  if (!who.length) return '';
  if (who.indexOf('*') >= 0) return 'je Person';
  if (who.indexOf('adults') >= 0) return 'je Erwachsenem';
  if (who.indexOf('kids') >= 0) return 'je Kind';
  const names = people.filter((p) => who.indexOf(p.id) >= 0).map((p) => p.name);
  return names.length ? 'nur ' + names.join(', ') : 'nur für gelöschte Person';
}
