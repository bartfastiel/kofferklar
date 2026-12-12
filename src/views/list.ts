// A blank list (#/liste, once it has an entry #/r/<id>): type, Enter, type on. No questions, categories or priorities.
// The field stays at the top, because on a phone the keyboard covers everything at the bottom; the newest entry is
// right below it. Nothing is stored before the first entry, so opening a list by mistake leaves nothing behind.
import type { Item, Trip } from '../data/types.ts';
import { tellPlace } from '../live.ts';
import { current, link } from '../nav.ts';
import { plan, progress, type Line } from '../plan.ts';
import { addToList, changeTrip, deleteItem, items, saveItem, trip } from '../state.ts';
import { clear, h, toast } from '../ui/dom.ts';
import { hidePacked, setHidePacked, tick, tripActions } from './trip.ts';

const fold = (s: string) => s.trim().toLowerCase();

/** the draft became a real list: from now on it has an address of its own (reload, back button) */
function settle(id: string): void {
  if (current().route !== 'list') return;
  history.replaceState(null, '', link('trip', id));
  tellPlace();
}

/** the name in the header: tap and overwrite */
export function listTitle(start: Trip): HTMLElement {
  const input = h('input', {
    type: 'text',
    class: 'title',
    value: start.title,
    maxlength: 80,
    'aria-label': 'Name der Liste',
    autocomplete: 'off',
    enterkeyhint: 'done',
    onfocus: () => window.setTimeout(() => document.activeElement === input && input.select()),
    onkeydown: (e: Event) => {
      if ((e as KeyboardEvent).key === 'Enter') input.blur();
    },
    onchange: () => {
      const t = trip(start.id) || start;
      const title = input.value.trim();
      if (!title) return void (input.value = t.title);
      void changeTrip(t, (x) => ({ ...x, title })).then(() => settle(t.id));
    },
  });
  return input;
}

/** returns a function that redraws the entries (after a sync) */
export function listView(root: HTMLElement, start: Trip): () => void {
  const now = (): Trip => trip(start.id) || start;
  let hide = hidePacked();
  // one after the other: the second entry may come before the first one is stored
  let queue: Promise<void> = Promise.resolve();

  const input = h('input', {
    type: 'text',
    class: 'entry',
    placeholder: 'Was muss mit?',
    'aria-label': 'Neuer Eintrag',
    maxlength: 120,
    autocomplete: 'off',
    autocapitalize: 'sentences',
    enterkeyhint: 'go',
    onpaste: (e: Event) => {
      // a list from a chat or a note: one entry per line
      const lines = ((e as ClipboardEvent).clipboardData?.getData('text') || '').split(/\r?\n/).map((l) => l.replace(/^\s*([-*•–]|\d+[.)])\s+/, '').trim()).filter(Boolean);
      if (lines.length < 2) return;
      e.preventDefault();
      void enter(lines);
    },
  });
  const status = h('p', { class: 'progress-text', role: 'status' });
  const bar = h('progress', { class: 'packed', 'aria-label': 'Eingepackt' });
  const hideSwitch = h(
    'label',
    { class: 'switch' },
    h('input', { type: 'checkbox', checked: hide, onchange: (e: Event) => (setHidePacked((hide = (e.target as HTMLInputElement).checked)), render()) }),
    'Eingepacktes ausblenden',
  );
  const list = h('div', { class: 'list' });

  function enter(names: string[]): Promise<void> {
    return (queue = queue.then(async () => {
      const t = now();
      const known = new Set(items().filter((i) => i.trip === t.id).map((i) => fold(i.name)));
      const fresh = names.filter((n) => !known.has(fold(n)) && known.add(fold(n)));
      if (fresh.length) {
        await addToList(t, fresh);
        settle(t.id);
      }
      render();
      if (!fresh.length) status.textContent = names.length === 1 ? `„${names[0]}“ steht schon drauf.` : 'Steht alles schon drauf.';
    }));
  }

  function submit(): Promise<void> {
    const name = input.value.trim();
    input.value = '';
    return name ? enter([name]) : Promise.resolve();
  }

  function renderHead(): void {
    const p = progress(plan(items(), now()));
    bar.max = Math.max(1, p.total);
    bar.value = p.done;
    status.textContent = !p.total ? '' : p.done === p.total ? 'Alles eingepackt – gute Reise!' : p.done ? `${p.done} von ${p.total} eingepackt` : p.total === 1 ? '1 Eintrag' : `${p.total} Einträge`;
    hideSwitch.hidden = !p.done;
  }

  function row(l: Line): HTMLElement {
    let i: Item = l.item;
    const name = h('span', { class: 'name' }, i.name);
    const check = h(
      'button',
      {
        type: 'button',
        class: 'check',
        role: 'checkbox',
        'aria-checked': String(l.checked),
        onclick: () => {
          const on = !now().checked[i.id];
          el.classList.toggle('checked', on);
          check.setAttribute('aria-checked', String(on));
          void changeTrip(now(), (t) => tick(t, i.id, on)).then(renderHead);
          if (hide && on) window.setTimeout(() => el.remove(), 350);
        },
      },
      h('span', { class: 'box', 'aria-hidden': 'true' }),
      h('span', { class: 'text' }, name),
    );
    const edit = h('input', {
      type: 'text',
      value: i.name,
      maxlength: 120,
      'aria-label': 'Eintrag ändern',
      autocomplete: 'off',
      enterkeyhint: 'done',
      onkeydown: (e: Event) => {
        if ((e as KeyboardEvent).key !== 'Enter') return;
        edit.blur();
        toggle();
      },
      // updates the row in place: redrawing here would swallow a tap on „Entfernen“
      onchange: () => {
        const v = edit.value.trim();
        if (!v) return void (edit.value = i.name);
        i = { ...i, name: v };
        name.textContent = v;
        void saveItem(i);
      },
    });
    const remove = () =>
      void deleteItem(i.id).then(() => {
        render();
        toast(i.name + ' entfernt', { label: 'Rückgängig', run: () => void saveItem(i).then(render) });
      });
    const actions = h('div', { class: 'row-actions', hidden: true }, edit, h('button', { type: 'button', class: 'danger', onclick: remove }, 'Entfernen'));
    const more = h('button', { type: 'button', class: 'more', 'aria-label': 'Ändern: ' + i.name, 'aria-expanded': 'false', onclick: () => toggle() }, '⋯');
    const toggle = () => {
      actions.hidden = !actions.hidden;
      more.setAttribute('aria-expanded', String(!actions.hidden));
    };
    const el = h('li', { class: 'line' + (l.checked ? ' checked' : ''), 'data-id': i.id }, check, more, actions);
    return el;
  }

  function render(): void {
    renderHead();
    clear(list);
    const t = now();
    const all = plan(items(), t).flatMap((s) => s.lines).sort((a, b) => b.item.created - a.item.created);
    const shown = all.filter((l) => !(hide && l.checked));
    if (shown.length) list.append(h('ul', { class: 'lines' }, shown.map(row)));
    else list.append(h('p', { class: 'empty' }, all.length ? 'Alles eingepackt.' : 'Eintippen, Enter, nächster Eintrag.'));
    if (trip(t.id)) list.append(tripActions(t, 'Liste', render));
  }

  root.append(
    h(
      'div',
      { class: 'trip-head' },
      h(
        'form',
        { class: 'entry-form', onsubmit: (e: Event) => (e.preventDefault(), void submit()) },
        input,
        // keeps the focus in the field, so the keyboard stays open
        h('button', { type: 'submit', class: 'primary', 'aria-label': 'Hinzufügen', onmousedown: (e: Event) => e.preventDefault() }, '+'),
      ),
      bar,
      h('div', { class: 'list-status' }, status, hideSwitch),
    ),
    list,
  );
  render();
  // an existing list is mostly opened to pack: no keyboard popping up on a phone; with a mouse nothing is in the way
  if (!trip(start.id) || matchMedia('(hover: hover) and (pointer: fine)').matches) input.focus();

  // leaving with a word still in the field: keep it, and draw the page now open again so it counts there
  window.addEventListener(
    'hashchange',
    () => {
      const left = input.value.trim();
      if (left) void submit().then(() => (window.dispatchEvent(new Event('hashchange')), toast(left + ' noch notiert')));
    },
    { once: true },
  );
  return render;
}
