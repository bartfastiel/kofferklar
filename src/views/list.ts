// A list (#/liste, once it has an entry #/r/<id>): type, Enter, type on. „Standardsets“ adds ready-made entries from the
// collection (src/views/sets.ts); they stand below the typed ones, by category. With people on the list, shared things
// come first, then a section per person that folds away; what is open is remembered on the device.
// The field stays at the top, because on a phone the keyboard covers everything at the bottom; the newest entry is
// right below it. Nothing is stored before the first entry, so opening a list by mistake leaves nothing behind.
import type { Answers, Item, Person, Trip } from '../data/types.ts';
import { tellPlace } from '../live.ts';
import { current, link, rememberTrip } from '../nav.ts';
import { fold, owners, plan, tally, tickKey, travellers, type Line } from '../plan.ts';
import { addToList, changeTrip, deleteItem, items, people, restore, saveItem, trip } from '../state.ts';
import { account } from '../sync.ts';
import { chips } from '../ui/chips.ts';
import { clear, h, toast } from '../ui/dom.ts';
import { whoChips } from '../ui/who.ts';
import { peoplePicker } from './people.ts';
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

const OPEN_KEY = 'kofferklar.open';

/** which people are unfolded on this device; until something was tapped only the one who is signed in */
function unfolded(): Record<string, boolean> {
  try {
    return (JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function isOpen(id: string): boolean {
  const me = account();
  return unfolded()[id] ?? (!!me && me.user.id === id);
}

function setOpen(id: string, on: boolean): void {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify({ ...unfolded(), [id]: on }));
  } catch {}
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
  let choosing: '' | 'sets' | 'people' = '';
  /** the person new entries are for; empty: shared */
  let target = '';
  const counts = new Map<string, HTMLElement>();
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
  const targets = h('div', { class: 'targets', hidden: true });
  const lines = (t: Trip): Line[] => plan(items(), t, people()).flatMap((s) => s.lines);

  function enter(names: string[]): Promise<void> {
    return (queue = queue.then(async () => {
      const t = now();
      const to = target;
      const there = lines(t).filter((l) => (l.person ? l.person.id : '') === to);
      const known = new Set(there.map((l) => fold(l.item.name)));
      // taken off the list before and typed again: back on it
      const back = there.filter((l) => l.skipped && names.some((n) => fold(n) === fold(l.item.name)));
      const fresh = names.filter((n) => !known.has(fold(n)) && known.add(fold(n)));
      if (back.length) await changeTrip(t, (x) => back.reduce((y, l) => skip(skip(y, l.key, false), l.item.id, false), x));
      if (fresh.length) {
        await addToList(t, fresh, to);
        if (to) setOpen(to, true);
        settle(t.id);
      }
      choosing = '';
      render();
      if (!fresh.length && !back.length) status.textContent = names.length === 1 ? `„${names[0]}“ steht schon drauf.` : 'Steht alles schon drauf.';
    }));
  }

  function changeList(change: (t: Trip) => Trip): Promise<void> {
    return (queue = queue.then(async () => {
      const t = now();
      await changeTrip(t, change);
      settle(t.id);
      renderHead();
    }));
  }

  const changeSets = (change: (a: Answers) => Answers) => changeList((x) => ({ ...x, answers: change(x.answers) }));
  const changePeople = (ids: string[]) => changeList((x) => ({ ...x, people: ids }));

  function submit(): Promise<void> {
    const name = input.value.trim();
    input.value = '';
    return name ? enter([name]) : Promise.resolve();
  }

  function renderHead(): void {
    const all = lines(now());
    const p = tally(all);
    for (const [id, el] of counts) {
      const own = tally(all.filter((l) => (l.person ? l.person.id : '') === id));
      el.textContent = own.total && own.done === own.total ? '✓' : `${own.done}/${own.total}`;
      el.setAttribute('aria-label', `${own.done} von ${own.total} eingepackt`);
    }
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
          const on = !now().checked[l.key];
          el.classList.toggle('checked', on);
          check.setAttribute('aria-checked', String(on));
          void changeTrip(now(), (t) => tick(t, l.key, on)).then(renderHead);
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
        list.querySelectorAll('[data-item="' + CSS.escape(i.id) + '"] .name').forEach((el) => (el.textContent = v));
        void saveItem(i);
      },
    });
    const remove = () =>
      void deleteItem(i.id).then(() => {
        render();
        toast(i.name + ' entfernt', { label: 'Rückgängig', run: () => void restore({ items: [i] }).then(render) });
      });
    // from a set: the item itself stays in the collection
    const leave = (on: boolean) => void changeTrip(now(), (t) => skip(t, l.key, on)).then(render);
    const leaveOut = () => (leave(true), toast(i.name + (l.person ? `: für ${l.person.name}` : ':') + ' diesmal nicht nötig', { label: 'Rückgängig', run: () => leave(false) }));
    const going = travellers(now(), people());
    // several people have it: only this one does without
    const several = !!l.person && owners(i, going).length > 1;
    const actions = h('div', { class: 'row-actions', hidden: true });
    if (own) {
      actions.classList.add('own');
      actions.append(edit, h('a', { class: 'button ghost', href: link('item', i.id, 'trip=' + now().id) }, 'Für Sets merken'), h('button', { type: 'button', class: 'danger', onclick: several ? leaveOut : remove }, 'Entfernen'));
    } else {
      actions.append(
        h('a', { class: 'button ghost', href: link('item', i.id, 'trip=' + now().id) }, 'Bearbeiten'),
        h('button', { type: 'button', class: 'danger', onclick: leaveOut }, 'Entfernen'),
      );
    }
    const more = h('button', { type: 'button', class: 'more', 'aria-label': 'Ändern: ' + i.name + (l.person ? ' für ' + l.person.name : ''), 'aria-expanded': 'false', onclick: () => toggle() }, '⋯');
    const toggle = () => {
      actions.hidden = !actions.hidden;
      actions.querySelector('.who-panel')?.remove();
      if (!actions.hidden && going.length) actions.append(whoPanel(i, going, l));
      more.setAttribute('aria-expanded', String(!actions.hidden));
    };
    const el = h('li', { class: 'line' + (own ? '' : ' p' + i.priority) + (l.checked ? ' checked' : ''), 'data-id': l.key, 'data-item': i.id }, check, more, actions);
    return el;
  }

  /** in the menu of a row: who has it packed already, tick it for everyone, change whose thing it is */
  function whoPanel(i: Item, going: Person[], l: Line): HTMLElement {
    const box = h('div', { class: 'who-panel' });
    const mine = lines(now()).filter((x) => x.item.id === i.id && x.person && !x.skipped);
    if (l.person && mine.length > 1) {
      const has = mine.filter((x) => x.checked).map((x) => (x.person as Person).name);
      const not = mine.filter((x) => !x.checked);
      box.append(h('p', null, not.length ? [has.length ? `Eingepackt: ${has.join(', ')}. ` : '', 'Fehlt noch: ' + not.map((x) => (x.person as Person).name).join(', ')].join('') : 'Haben alle eingepackt.'));
      const set = (on: boolean) => changeTrip(now(), (t) => not.reduce((y, x) => tick(y, x.key, on), t)).then(render);
      if (not.length) box.append(h('button', { type: 'button', class: 'ghost', onclick: () => void set(true).then(() => toast(i.name + ': bei allen eingepackt', { label: 'Rückgängig', run: () => void set(false) })) }, 'Für alle abhaken'));
    }
    let who = i.who || [];
    const save = h('button', { type: 'button', class: 'primary', hidden: true, onclick: () => void assign(i.id, who, going) }, 'Übernehmen');
    box.append(h('h3', null, 'Für wen?'), whoChips(who, going, (w) => ((who = w), (save.hidden = false))), i.trip ? '' : h('p', { class: 'muted' }, 'Gilt auch für künftige Listen.'), save);
    return box;
  }

  /** whose thing it is changes; what was packed stays packed */
  async function assign(id: string, who: string[], going: Person[]): Promise<void> {
    const old = items().find((x) => x.id === id);
    if (!old) return render();
    const next: Item = { ...old, who };
    if (!who.length) delete next.who;
    const before = owners(old, going);
    const after = owners(next, going);
    await saveItem(next);
    await changeTrip(now(), (t) => {
      const packed = before.length ? before.every((p) => t.checked[tickKey(id, p.id)]) : !!t.checked[id];
      if (!packed || !before.length === !after.length) return t;
      return after.length ? after.reduce((y, p) => tick(y, tickKey(id, p.id), true), tick(t, id, false)) : tick(t, id, true);
    });
    render();
  }

  /** ticked before there were people on the list: only who packed knows whose toothbrush that was */
  function earlierTicks(t: Trip, going: Person[]): HTMLElement | null {
    const old = lines(t).filter((l) => l.person && !l.skipped && t.checked[l.item.id]);
    const ids = Array.from(new Set(old.map((l) => l.item.id)));
    if (!ids.length) return null;
    const settleTicks = (whose: (p: Person) => boolean) =>
      void changeTrip(now(), (x) => old.reduce((y, l) => (whose(l.person as Person) ? tick(y, l.key, true) : y), ids.reduce((y, id) => tick(y, id, false), x))).then(render);
    return h(
      'div',
      { class: 'notice ask', role: 'group', 'aria-label': 'Schon abgehakt' },
      h('p', null, ids.length === 1 ? `„${old[0].item.name}“ war schon abgehakt. Für wen gilt das?` : `${ids.length} persönliche Dinge waren schon abgehakt. Für wen gilt das?`),
      h(
        'div',
        { class: 'chips' },
        h('button', { type: 'button', class: 'chip', onclick: () => settleTicks(() => true) }, 'Alle'),
        going.map((p) => h('button', { type: 'button', class: 'chip', onclick: () => settleTicks((x) => x.id === p.id) }, 'Nur ' + p.name)),
        h('button', { type: 'button', class: 'chip', onclick: () => settleTicks(() => false) }, 'Niemand'),
      ),
    );
  }

  function renderTargets(going: Person[]): void {
    if (!going.some((p) => p.id === target)) target = '';
    clear(targets);
    targets.hidden = !going.length || !!choosing;
    if (!going.length) return;
    const options = [{ tag: '', label: 'Gemeinsam' }, ...going.map((p) => ({ tag: p.id, label: p.name }))];
    const box = chips('Eintragen für', options, [target], false, (sel) => {
      target = sel[0] || '';
      renderTargets(going);
      input.focus();
    });
    // keeps the keyboard open
    box.addEventListener('mousedown', (e) => e.preventDefault());
    targets.append(box);
  }

  function render(): void {
    counts.clear();
    clear(list);
    const t = now();
    const going = travellers(t, people());
    renderTargets(going);
    const close = () => ((choosing = ''), render(), window.scrollTo(0, 0));
    if (choosing === 'sets') return void list.append(setsView(now, changeSets, close));
    if (choosing === 'people') return void list.append(peoplePicker(now, changePeople, close));
    const names = setNames(t.answers);
    list.append(
      h(
        'button',
        { type: 'button', class: 'ghost wide sets-open', onclick: () => ((choosing = 'sets'), render(), window.scrollTo(0, 0)) },
        h('span', null, names.length ? 'Standardsets: ' + names.join(', ') : '+ Standardsets'),
      ),
      h(
        'button',
        { type: 'button', class: 'ghost wide sets-open', onclick: () => ((choosing = 'people'), render(), window.scrollTo(0, 0)) },
        h('span', null, going.length ? 'Personen: ' + going.map((p) => p.name).join(', ') : '+ Personen'),
      ),
    );
    const asked = earlierTicks(t, going);
    if (asked) list.append(asked);
    const sections = plan(items(), t, people());
    const all = sections.flatMap((s) => s.lines).filter((l) => !l.skipped);
    const visible = (l: Line) => !l.skipped && !(hide && l.checked);
    /** the entries of one person, or the shared ones: typed first, then by category */
    const block = (box: HTMLElement, person: string, level: 'h2' | 'h3') => {
      const own = (l: Line) => (l.person ? l.person.id : '') === person && visible(l);
      const typed = all.filter((l) => l.item.trip && own(l)).sort((a, b) => b.item.created - a.item.created);
      if (typed.length) box.append(h('ul', { class: 'lines' }, typed.map(row)));
      for (const s of sections) {
        const some = s.lines.filter((l) => !l.item.trip && own(l));
        if (some.length) box.append(h(level, { class: 'cat' }, s.category), h('ul', { class: 'lines' }, some.map(row)));
      }
    };
    const count = (id: string) => {
      const el = h('span', { class: 'count' });
      counts.set(id, el);
      return el;
    };
    if (going.length && all.some((l) => !l.person)) list.append(h('h2', { class: 'group' }, h('span', { class: 'name' }, 'Gemeinsam'), count('')));
    block(list, '', going.length ? 'h3' : 'h2');
    for (const p of going) {
      const box = h('div');
      block(box, p.id, 'h3');
      if (!box.childNodes.length) box.append(h('p', { class: 'empty' }, all.some((l) => l.person && l.person.id === p.id) ? 'Alles eingepackt.' : 'Noch nichts. Standardsets antippen oder etwas eintippen.'));
      list.append(
        h(
          'details',
          { class: 'person', open: isOpen(p.id), 'data-person': p.id },
          h('summary', { onclick: (e: Event) => setOpen(p.id, !((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open) }, h('span', { class: 'name' }, p.name), count(p.id)),
          box,
        ),
      );
    }
    renderHead();
    if (!going.length && !all.some(visible)) list.append(h('p', { class: 'empty' }, all.length ? 'Alles eingepackt.' : 'Eintippen, Enter, nächster Eintrag.'));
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
      targets,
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
