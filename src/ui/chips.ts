// Chips: tap to choose; one (radio) or many (toggle). Big tap targets for the configurator. A tap updates the chips in
// place, so keyboard focus stays where it was; arrow keys move between chips, a single choice is one tab stop.
import { tagLabel, type Option } from '../data/questions.ts';
import type { Item } from '../data/types.ts';
import { h } from './dom.ts';

export function chips(label: string, options: Option[], selected: string[], multi: boolean, onChange: (sel: string[]) => void): HTMLElement {
  const box = h('div', { class: 'chips', role: multi ? 'group' : 'radiogroup', 'aria-label': label });
  let sel = selected.slice();
  const buttons = options.map((o) =>
    h(
      'button',
      {
        type: 'button',
        class: 'chip',
        role: multi ? null : 'radio',
        'data-tag': o.tag,
        onclick: () => {
          const on = sel.indexOf(o.tag) >= 0;
          if (multi) sel = on ? sel.filter((t) => t !== o.tag) : sel.concat(o.tag);
          else sel = on ? [] : [o.tag];
          update(o.tag);
          onChange(sel);
        },
      },
      h('span', null, o.label),
      o.hint ? h('small', null, o.hint) : null,
    ),
  );
  // a single choice is one tab stop: the chosen chip (or the focused one, or the first)
  const update = (stop?: string) => {
    const tabStop = sel[0] || stop || options[0]?.tag;
    buttons.forEach((b, i) => {
      const on = sel.indexOf(options[i].tag) >= 0;
      b.classList.toggle('on', on);
      b.setAttribute(multi ? 'aria-pressed' : 'aria-checked', String(on));
      if (!multi) b.tabIndex = options[i].tag === tabStop ? 0 : -1;
    });
  };
  box.addEventListener('keydown', (e: KeyboardEvent) => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const last = buttons.length - 1;
    const moves: Record<string, number> = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: last };
    const j = moves[e.key];
    if (j === undefined) return;
    e.preventDefault();
    // moving does not choose (choosing a single answer moves the configurator on); Space or Enter does
    const to = j > last ? 0 : j < 0 ? last : j;
    if (!multi) buttons.forEach((b, k) => (b.tabIndex = k === to ? 0 : -1));
    buttons[to].focus();
  });
  update();
  box.append(...buttons);
  return box;
}

/** „bei Angeln oder Zelt + Flugzeug · außer Nur Handgepäck“ */
export function describeWhen(i: Pick<Item, 'when' | 'unless' | 'trip'>): string {
  if (i.trip) return 'nur für eine Reise';
  const when = i.when.length ? 'bei ' + i.when.map((g) => g.map(tagLabel).join(' + ')).join(' oder ') : 'bei jeder Reise';
  return when + (i.unless.length ? ' · außer ' + i.unless.map(tagLabel).join(', ') : '');
}
