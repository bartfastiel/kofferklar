// Adding what was missing on a trip (#/fehlt/<trip>) and editing an item (#/ding/<id>, new: #/ding).
// Adding asks one thing beyond the name: for which trips it should come up in future – the tags of this trip are
// offered, so „Sturmfeuerzeug“ on a fishing trip becomes „bei Angeln“.
import { CATEGORIES, tagGroups, tagLabel } from '../data/questions.ts';
import type { Item, Priority, Quantity } from '../data/types.ts';
import { foldName, knownItem, learn } from '../learn.ts';
import { go, link } from '../nav.ts';
import { byCategory, fold, matches, tagsOf } from '../plan.ts';
import { changeTrip, deleteItem, item, items, newItem, people, restore, saveItem, trip } from '../state.ts';
import { chips, describeWhen } from '../ui/chips.ts';
import { clear, confirmButton, h, segmented, toast } from '../ui/dom.ts';
import { clearDraft, loadDraft, saveDraft } from '../ui/draft.ts';
import { whoChips } from '../ui/who.ts';

const PRIOS: { value: string; label: string }[] = [
  { value: '1', label: 'Unverzichtbar' },
  { value: '2', label: 'Wichtig' },
  { value: '3', label: 'Optional' },
];

function categories(): string[] {
  const all = CATEGORIES.slice();
  for (const i of items()) if (all.indexOf(i.category) < 0) all.push(i.category);
  return all.sort(byCategory);
}

function categoryField(value: string, onChange: (v: string) => void): HTMLElement {
  const listId = 'cats';
  return h(
    'label',
    { class: 'field' },
    'Kategorie',
    h('input', { type: 'text', list: listId, value, maxlength: 40, oninput: (e: Event) => onChange((e.target as HTMLInputElement).value) }),
    h('datalist', { id: listId }, categories().map((c) => h('option', { value: c }))),
  );
}

/** quantity: once, per day or per night, with „one per n“, extra and maximum */
function quantityField(q: Quantity | undefined, onChange: (q: Quantity | undefined) => void): HTMLElement {
  let cur = q ? { ...q } : undefined;
  const extra = h('div', { class: 'qty-fields' });
  const num = (label: string, key: 'every' | 'add' | 'max') =>
    h(
      'label',
      { class: 'field small' },
      label,
      h('input', {
        type: 'number',
        inputmode: 'numeric',
        min: 0,
        max: 99,
        value: cur && cur[key] ? cur[key] : '',
        oninput: (e: Event) => {
          if (!cur) return;
          const v = Number((e.target as HTMLInputElement).value);
          if (v > 0) cur[key] = v;
          else delete cur[key];
          onChange(cur);
        },
      }),
    );
  const render = () => {
    clear(extra);
    if (cur) extra.append(num('je … Tage eins', 'every'), num('extra', 'add'), num('höchstens', 'max'));
  };
  render();
  return h(
    'div',
    { class: 'field' },
    h('span', null, 'Menge'),
    segmented(
      'Menge',
      [
        { value: 'once', label: 'Einmal' },
        { value: 'day', label: 'Je Tag' },
        { value: 'night', label: 'Je Nacht' },
      ],
      cur ? cur.per : 'once',
      (v) => {
        cur = v === 'day' || v === 'night' ? { ...(cur || {}), per: v } : undefined;
        render();
        onChange(cur);
      },
      false,
    ),
    extra,
  );
}

function unlessField(selected: string[], onChange: (sel: string[]) => void): HTMLElement {
  return h(
    'details',
    { class: 'field', open: selected.length > 0 },
    h('summary', null, 'Außer bei …' + (selected.length ? ' (' + selected.map(tagLabel).join(', ') + ')' : '')),
    h('p', { class: 'muted' }, 'Nie vorschlagen, wenn eines davon zutrifft – z. B. Sturmfeuerzeug außer bei Flugzeug.'),
    tagGroups().map((g) => h('div', { class: 'tag-group' }, h('h3', null, g.title), chips(g.title, g.options, selected, true, onChange))),
  );
}

/** keeps the form's state as a draft after every input or tap (the fields' own handlers run first) */
function keepDraft(form: HTMLElement, key: string, blank: string, state: () => unknown): void {
  let last = JSON.stringify(state());
  const keep = () => {
    const now = JSON.stringify(state());
    if (now === last) return;
    last = now;
    if (now === blank) clearDraft(key);
    else saveDraft(key, state());
  };
  form.addEventListener('input', keep);
  form.addEventListener('click', keep);
}

function draftHint(key: string, reopen: () => void): HTMLElement {
  return h(
    'div',
    { class: 'draft-hint muted', role: 'status' },
    'Entwurf wiederhergestellt',
    h('button', { type: 'button', class: 'ghost', onclick: () => (clearDraft(key), reopen()) }, 'Verwerfen'),
  );
}

interface AddDraft {
  name: string;
  category?: string;
  priority?: Priority;
  mode: 'match' | 'always' | 'once';
  group: string[];
  unless: string[];
  qty?: Quantity;
}

/** an edit draft belongs to the version of the item it started from */
interface ItemDraft {
  base?: number;
  item: Item;
}

export function addView(root: HTMLElement, tripId: string): void {
  const t = trip(tripId);
  if (!t) return void root.appendChild(h('p', { class: 'empty' }, 'Diese Reise gibt es nicht mehr.'));
  const tags = tagsOf(t.answers);
  const tripTags = Array.from(tags);
  const acts = t.answers.pick.activities || [];
  let name = '';
  // undefined until chosen by hand: a known item keeps what it has
  let category: string | undefined;
  let priority: Priority | undefined;
  let busy = false;
  let mode: AddDraft['mode'] = 'match';
  let group: string[] = acts.length === 1 ? acts.slice() : [];
  let unless: string[] = [];
  let qty: Quantity | undefined;
  const draftKey = 'add.' + tripId;
  const state = (): AddDraft => ({ name, category, priority, mode, group, unless, qty });
  const blank = JSON.stringify(state());
  const draft = loadDraft<AddDraft>(draftKey);
  if (draft) ({ name, category, priority, mode, group, unless, qty } = draft);
  const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
  const modeBox = h('div');

  const known = () => knownItem(items(), name);
  const prioBox = h('div');
  const renderKnown = () => {
    const k = known();
    if (category === undefined) catInput.value = k ? k.category : 'Sonstiges';
    clear(prioBox);
    prioBox.append(segmented('Priorität', PRIOS, String(priority || (k ? k.priority : 2)), (v) => (priority = Number(v || 2) as Priority), false));
    status.textContent = knownText(k);
  };
  function knownText(k: Item | undefined): string {
    const now = trip(tripId) || t!;
    const own = items().some((i) => i.trip === tripId && foldName(i.name) === foldName(name));
    if (k && matches(k, tags)) return `„${k.name}“ steht schon auf dieser Liste${now.skipped[k.id] ? ', unter „Diesmal nicht nötig“. Speichern nimmt es wieder auf' : ''}.`;
    if (own) return mode === 'once' ? `„${name.trim()}“ steht schon auf dieser Liste.` : `„${name.trim()}“ war bisher nur für diese Reise notiert. Speichern merkt es sich für künftige.`;
    if (!k) return '';
    const then = mode === 'once' ? 'setzt es nur diesmal auf die Liste' : mode === 'always' ? 'schlägt es künftig bei jeder Reise vor' : 'ergänzt die gewählten Merkmale';
    return `„${k.name}“ kennt Kofferklar schon (${describeWhen(k)}). Speichern ${then}.`;
  }

  const nameInput = h('input', {
    type: 'text',
    list: 'known',
    value: name,
    maxlength: 80,
    required: true,
    autocomplete: 'off',
    oninput: (e: Event) => {
      name = (e.target as HTMLInputElement).value;
      renderKnown();
    },
  });
  const catField = categoryField(category || 'Sonstiges', (v) => (category = v));
  const catInput = catField.querySelector('input') as HTMLInputElement;
  renderKnown();

  const renderMode = () => {
    clear(modeBox);
    if (mode !== 'match') return;
    modeBox.append(
      h('p', { class: 'muted' }, 'Tippe an, weshalb du es brauchst. Bei mehreren müssen alle zutreffen.'),
      chips(
        'Merkmale dieser Reise',
        tripTags.map((x) => ({ tag: x, label: tagLabel(x) })),
        group,
        true,
        (sel) => (group = sel),
      ),
      unlessField(unless, (sel) => (unless = sel)),
    );
  };
  renderMode();

  async function submit(): Promise<void> {
    const n = name.trim();
    if (!n) return void (status.textContent = 'Bitte einen Namen eingeben.'), nameInput.focus();
    if (mode === 'match' && !group.length) return void (status.textContent = 'Bitte mindestens ein Merkmal antippen – oder „Bei jeder Reise“ wählen.');
    if (busy) return;
    busy = true;
    const { item: saved, replaces } = learn(items(), t!, { name: n, mode, group, unless, category, priority, qty }, newItem);
    if (items().indexOf(saved) < 0) await saveItem(saved);
    clearDraft(draftKey);
    // what is added on the spot was usually just packed – or is still missing: leave it open
    await changeTrip(t!, (x) => {
      const skipped = { ...x.skipped };
      const checked = { ...x.checked };
      delete skipped[saved.id];
      if (replaces && checked[replaces.id]) {
        delete checked[replaces.id];
        checked[saved.id] = true;
      }
      return { ...x, skipped, checked };
    });
    if (replaces) await deleteItem(replaces.id);
    go('trip', t!.id);
    toast(mode === 'once' ? `${n}: nur für diese Reise` : `Gemerkt: ${n} – ${describeWhen(saved)}`);
  }

  const form = h(
      'form',
      {
        class: 'form',
        onsubmit: (e: Event) => {
          e.preventDefault();
          void submit();
        },
      },
      h('label', { class: 'field' }, 'Gegenstand', nameInput, h('datalist', { id: 'known' }, items().filter((i) => !i.trip).map((i) => h('option', { value: i.name })))),
      catField,
      h('div', { class: 'field' }, h('span', null, 'Wie wichtig?'), prioBox),
      h(
        'div',
        { class: 'field' },
        h('span', null, 'Künftig einpacken'),
        segmented(
          'Künftig einpacken',
          [
            { value: 'match', label: 'Bei passenden Reisen' },
            { value: 'always', label: 'Bei jeder Reise' },
            { value: 'once', label: 'Nur diesmal' },
          ],
          mode,
          (v) => {
            mode = (v || 'match') as typeof mode;
            renderMode();
            renderKnown();
          },
          false,
        ),
        modeBox,
      ),
      h('details', { class: 'field' }, h('summary', null, 'Menge'), quantityField(qty, (q) => (qty = q))),
      status,
      h('div', { class: 'form-actions' }, h('a', { class: 'button ghost', href: link('trip', t.id) }, 'Abbrechen'), h('button', { type: 'submit', class: 'primary' }, 'Speichern')),
    );
  keepDraft(form, draftKey, blank, state);
  if (draft) root.append(draftHint(draftKey, () => (clear(root), addView(root, tripId))));
  root.append(form);
  nameInput.focus();
}

export function itemView(root: HTMLElement, id: string, params: URLSearchParams): void {
  const back = params.get('trip') ? link('trip', params.get('trip') as string) : link('items');
  const existing = id ? item(id) : undefined;
  if (id && !existing) return void root.appendChild(h('p', { class: 'empty' }, 'Diesen Gegenstand gibt es nicht mehr.'));
  let it: Item = existing ? JSON.parse(JSON.stringify(existing)) : newItem({ name: '', category: 'Sonstiges', priority: 2, when: [], unless: [] });
  const draftKey = 'item.' + (id || 'new');
  const base = existing?.updated;
  const state = (): ItemDraft => ({ base, item: it });
  const blank = JSON.stringify(state());
  let draft = loadDraft<ItemDraft>(draftKey);
  // changed by someone else (or on another device) in the meantime: the newer version wins
  if (draft && draft.base !== base) {
    clearDraft(draftKey);
    draft = undefined;
  }
  if (draft) it = draft.item;
  const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
  const whenBox = h('div', { class: 'when' });

  function renderWhen(): void {
    clear(whenBox);
    if (it.trip) {
      const tr = trip(it.trip);
      whenBox.append(
        h('p', null, 'Nur für die Reise „' + (tr ? tr.title : '…') + '“.'),
        h('button', { type: 'button', class: 'ghost', onclick: () => (delete it.trip, renderWhen()) }, 'Künftig auch bei anderen Reisen'),
      );
      return;
    }
    whenBox.append(h('p', { class: 'muted' }, it.when.length ? 'Vorschlagen, wenn eine dieser Zeilen ganz zutrifft:' : 'Wird bei jeder Reise vorgeschlagen.'));
    it.when.forEach((g, gi) => {
      whenBox.append(
        h(
          'div',
          { class: 'when-row' },
          gi > 0 ? h('span', { class: 'or' }, 'oder') : null,
          h('span', { class: 'tags' }, g.map((x) => h('span', { class: 'tag' }, tagLabel(x)))),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Bedingung entfernen', onclick: () => (it.when.splice(gi, 1), renderWhen()) }, '✕'),
        ),
      );
    });
    let draft: string[] = [];
    const picker = h(
      'details',
      { class: 'field' },
      h('summary', null, '+ Bedingung hinzufügen'),
      h('p', { class: 'muted' }, 'Alle gewählten Merkmale müssen zutreffen.'),
      tagGroups().map((gr) => h('div', { class: 'tag-group' }, h('h3', null, gr.title), chips(gr.title, gr.options, [], true, (sel) => {
        draft = draft.filter((x) => !gr.options.some((o) => o.tag === x)).concat(sel);
      }))),
      h('button', { type: 'button', class: 'primary', onclick: () => (draft.length ? (it.when.push(draft), renderWhen()) : undefined) }, 'Hinzufügen'),
    );
    whenBox.append(picker, unlessField(it.unless, (sel) => (it.unless = sel)));
  }
  renderWhen();

  async function submit(): Promise<void> {
    it.name = it.name.trim();
    it.category = it.category.trim() || 'Sonstiges';
    if (!it.name) return void (status.textContent = 'Bitte einen Namen eingeben.');
    // a second item of the same name would come up twice on every list
    const twin = it.trip ? undefined : knownItem(items(), it.name, it.id);
    if (twin && (!existing || existing.trip || foldName(existing.name) !== foldName(it.name))) {
      clear(status);
      status.append(`„${twin.name}“ gibt es schon (${describeWhen(twin)}). `, h('a', { href: link('item', twin.id) }, 'Öffnen'));
      return;
    }
    if (!it.qty) delete it.qty;
    if (!it.note) delete it.note;
    // remembered from a list: the collection gets a copy, the entry stays where it is (whatever sets the list has)
    const from = existing && existing.trip && !it.trip ? trip(existing.trip) : undefined;
    if (from && from.free) {
      if (items().some((i) => !i.trip && fold(i.name) === fold(it.name))) return void (status.textContent = `„${it.name}“ gibt es in der Sammlung schon.`);
      it = newItem(it);
    }
    await saveItem(it);
    clearDraft(draftKey);
    location.hash = back;
    toast('Gespeichert: ' + it.name);
  }

  const form = h(
      'form',
      {
        class: 'form',
        onsubmit: (e: Event) => {
          e.preventDefault();
          void submit();
        },
      },
      h('label', { class: 'field' }, 'Gegenstand', h('input', { type: 'text', value: it.name, maxlength: 80, required: true, oninput: (e: Event) => (it.name = (e.target as HTMLInputElement).value) })),
      categoryField(it.category, (v) => (it.category = v)),
      h('div', { class: 'field' }, h('span', null, 'Wie wichtig?'), segmented('Priorität', PRIOS, String(it.priority), (v) => (it.priority = Number(v || 2) as Priority), false)),
      h('div', { class: 'field' }, h('span', null, 'Für wen?'), whoChips(it.who || [], people(), (who) => (who.length ? (it.who = who) : delete it.who))),
      h('div', { class: 'field' }, h('span', null, 'Wann?'), whenBox),
      quantityField(it.qty, (q) => (q ? (it.qty = q) : delete it.qty)),
      h('label', { class: 'field' }, 'Notiz', h('textarea', { rows: 2, maxlength: 300, oninput: (e: Event) => (it.note = (e.target as HTMLTextAreaElement).value.trim()) }, it.note || '')),
      status,
      h('div', { class: 'form-actions' }, h('a', { class: 'button ghost', href: back }, 'Abbrechen'), h('button', { type: 'submit', class: 'primary' }, 'Speichern')),
      existing ? h('div', { class: 'form-actions' }, confirmButton('Gegenstand löschen', 'Wirklich löschen?', () => {
        const gone = item(it.id); // as stored, without unsaved edits
        void deleteItem(it.id).then(() => {
          clearDraft(draftKey);
          location.hash = back;
          if (gone) toast(gone.name + ' gelöscht', { label: 'Rückgängig', run: () => void restore({ items: [gone] }).then(() => window.dispatchEvent(new Event('hashchange'))) });
        });
      })) : null,
    );
  keepDraft(form, draftKey, blank, state);
  if (draft) root.append(draftHint(draftKey, () => (clear(root), itemView(root, id, params))));
  root.append(form);
}
