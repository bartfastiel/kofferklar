// A list (#/liste, once it has an entry #/r/<id>): type, Enter, type on. „Standardsets“ adds ready-made entries from the
// collection (src/views/sets.ts); they stand below the typed ones, by category.
// The field stays at the top, because on a phone the keyboard covers everything at the bottom; the newest entry is
// right below it. Nothing is stored before the first entry, so opening a list by mistake leaves nothing behind.
import type { Answers, Item, Trip } from '../data/types.ts';
import { tellPlace } from '../live.ts';
import { current, link, rememberTrip } from '../nav.ts';
import { fold, plan, progress, type Line } from '../plan.ts';
import { addToList, changeTrip, deleteItem, items, saveItem, trip } from '../state.ts';
import { clear, h, toast } from '../ui/dom.ts';
import { setNames, setsView } from './sets.ts';
import { hidePacked, setHidePacked, tick, tripActions } from './trip.ts';

/** the draft became a real list: from now on it has an address of its own (reload, back button) */
function settle(id: string): void {
  if (current().route !== 'list') return;
  history.replaceState(null, '', link('trip', id));
  rememberTrip(id);
  tellPlace();
}

/** leave an entry of a set out of this list, or take it back */
function skip(t: Trip, id: string, on: boolean): Trip {
  const skipped = { ...t.skipped };
  if (on) skipped[id] = true;
  else delete skipped[id];
  return { ...t, skipped };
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
  let choosing = false;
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
      const lines = plan(items(), t).flatMap((s) => s.lines);
      const known = new Set(lines.map((l) => fold(l.item.name)));
      // taken off the list before and typed again: back on it
      const back = lines.filter((l) => l.skipped && names.some((n) => fold(n) === fold(l.item.name)));
      const fresh = names.filter((n) => !known.has(fold(n)) && known.add(fold(n)));
      if (back.length) await changeTrip(t, (x) => back.reduce((y, l) => skip(y, l.item.id, false), x));
      if (fresh.length) {
        await addToList(t, fresh);
        settle(t.id);
      }
      choosing = false;
      render();
      if (!fresh.length && !back.length) status.textContent = names.length === 1 ? `„${names[0]}“ steht schon drauf.` : 'Steht alles schon drauf.';
    }));
  }

  function changeSets(change: (a: Answers) => Answers): Promise<void> {
    return (queue = queue.then(async () => {
      const t = now();
      await changeTrip(t, (x) => ({ ...x, answers: change(x.answers) }));
      settle(t.id);
      renderHead();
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
    const own = !!i.trip;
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
      h(
        'span',
        { class: 'text' },
        h('span', { class: 'title-line' }, name, l.qty > 1 ? h('span', { class: 'qty' }, ' × ' + l.qty) : null, !own && i.priority === 1 ? h('span', { class: 'must', title: 'unverzichtbar' }, ' !') : null),
        !own && i.note ? h('small', null, i.note) : null,
      ),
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
    // from a set: the item itself stays in the collection
    const leave = (on: boolean) => void changeTrip(now(), (t) => skip(t, i.id, on)).then(render);
    const actions = h('div', { class: 'row-actions', hidden: true });
    if (own) {
      actions.classList.add('own');
      actions.append(edit, h('a', { class: 'button ghost', href: link('item', i.id, 'trip=' + now().id) }, 'Für Sets merken'), h('button', { type: 'button', class: 'danger', onclick: remove }, 'Entfernen'));
    } else {
      actions.append(
        h('a', { class: 'button ghost', href: link('item', i.id, 'trip=' + now().id) }, 'Bearbeiten'),
        h('button', { type: 'button', class: 'danger', onclick: () => (leave(true), toast(i.name + ': diesmal nicht nötig', { label: 'Rückgängig', run: () => leave(false) })) }, 'Entfernen'),
      );
    }
    const more = h('button', { type: 'button', class: 'more', 'aria-label': 'Ändern: ' + i.name, 'aria-expanded': 'false', onclick: () => toggle() }, '⋯');
    const toggle = () => {
      actions.hidden = !actions.hidden;
      more.setAttribute('aria-expanded', String(!actions.hidden));
    };
    const el = h('li', { class: 'line' + (own ? '' : ' p' + i.priority) + (l.checked ? ' checked' : ''), 'data-id': i.id }, check, more, actions);
    return el;
  }

  function render(): void {
    renderHead();
    clear(list);
    const t = now();
    if (choosing) return void list.append(setsView(now, changeSets, () => ((choosing = false), render(), window.scrollTo(0, 0))));
    const names = setNames(t.answers);
    list.append(
      h(
        'button',
        { type: 'button', class: 'ghost wide sets-open', onclick: () => ((choosing = true), render(), window.scrollTo(0, 0)) },
        h('span', null, names.length ? 'Standardsets: ' + names.join(', ') : '+ Standardsets'),
      ),
    );
    const sections = plan(items(), t);
    const all = sections.flatMap((s) => s.lines).filter((l) => !l.skipped);
    const visible = (l: Line) => !l.skipped && !(hide && l.checked);
    const typed = all.filter((l) => l.item.trip && visible(l)).sort((a, b) => b.item.created - a.item.created);
    if (typed.length) list.append(h('ul', { class: 'lines' }, typed.map(row)));
    for (const s of sections) {
      const lines = s.lines.filter((l) => !l.item.trip && visible(l));
      if (lines.length) list.append(h('h2', { class: 'cat' }, s.category), h('ul', { class: 'lines' }, lines.map(row)));
    }
    if (!all.some(visible)) list.append(h('p', { class: 'empty' }, all.length ? 'Alles eingepackt.' : 'Eintippen, Enter, nächster Eintrag.'));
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
