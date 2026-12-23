// People who travel along: chosen for a list (picker), and kept in the settings, where the owner can invite them – now,
// in two years or never. Access is an account with the person's id (server/people.ts).
import type { Person, Trip } from '../data/types.ts';
import { link } from '../nav.ts';
import { createPerson, deletePerson, people, savePerson } from '../state.ts';
import { account, currentMode, isOwner, post, syncInfo, syncNow } from '../sync.ts';
import { chips } from '../ui/chips.ts';
import { clear, confirmButton, h, toast } from '../ui/dom.ts';
import { invite } from './invite.ts';

/** name and „Kind“, for a new person */
function addForm(added: (p: Person) => void): HTMLElement {
  const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Neue Person', 'aria-label': 'Name der Person', autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done' });
  const kid = h('input', { type: 'checkbox' });
  let busy = false;
  return h(
    'form',
    {
      class: 'person-form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const n = name.value.trim();
        if (!n || busy) return void name.focus();
        if (people().some((p) => p.name.toLowerCase() === n.toLowerCase())) return toast(n + ' gibt es schon');
        busy = true;
        void createPerson(n, kid.checked).then((p) => {
          busy = false;
          name.value = '';
          kid.checked = false;
          added(p);
        });
      },
    },
    name,
    h('label', { class: 'switch' }, kid, 'Kind'),
    h('button', { type: 'submit', class: 'primary' }, 'Anlegen'),
  );
}

/** who comes along on this list; `change` stores the choice, `close` goes back to the entries */
export function peoplePicker(now: () => Trip, change: (ids: string[]) => Promise<void>, close: () => void): HTMLElement {
  const box = h('div');
  const render = () => {
    clear(box);
    const all = people();
    if (all.length) box.append(chips('Wer kommt mit?', all.map((p) => ({ tag: p.id, label: p.name })), now().people || [], true, (sel) => void change(sel)));
  };
  render();
  return h(
    'div',
    { class: 'sets' },
    h('h2', { class: 'cat' }, 'Wer kommt mit?'),
    h('p', { class: 'muted' }, 'Kleidung, Zahnbürste und Ähnliches steht dann bei jeder Person einzeln.'),
    box,
    addForm((p) => void change([...(now().people || []), p.id]).then(render)),
    h('p', null, h('a', { href: link('settings', undefined, 'trip=' + encodeURIComponent(now().id)) }, 'Personen verwalten und einladen')),
    h('button', { type: 'button', class: 'primary wide sets-done', onclick: close }, 'Fertig'),
  );
}

export function peopleCard(): HTMLElement {
  const me = account();
  const list = h('div', { class: 'people' });
  /** ids of people with access; unknown while offline */
  let access: Set<string> | null = null;
  let openId = '';
  let offline = false;

  const load = async () => {
    if (currentMode() !== 'server') return render();
    const res = await fetch('/api/members', { credentials: 'same-origin' }).catch(() => null);
    if (res && res.ok) access = new Set(((await res.json()) as { members: { id: string }[] }).members.map((m) => m.id));
    offline = !access;
    render();
  };

  /** the server has to know the person before it can invite them */
  async function inviteTo(body: object, box: HTMLElement): Promise<void> {
    await syncNow();
    // a sync that was already running may have started before the last change
    await syncNow();
    if (syncInfo().lastError) return void (clear(box), box.append(h('p', { class: 'hint' }, 'Einladen geht nur mit Verbindung.')));
    await invite(body, box);
  }

  function row(p: Person): HTMLElement {
    const mine = !!me && me.user.id === p.id;
    const has = !!access && access.has(p.id);
    const state = mine ? 'du' : !access ? '' : has ? 'hat Zugang' : 'ohne Zugang';
    const title = h('span', { class: 'name' }, p.name);
    const name = h('input', {
      type: 'text',
      value: p.name,
      maxlength: 40,
      'aria-label': 'Name von ' + p.name,
      autocomplete: 'off',
      enterkeyhint: 'done',
      onkeydown: (e: Event) => (e as KeyboardEvent).key === 'Enter' && name.blur(),
      onchange: () => {
        const n = name.value.trim();
        if (!n) return void (name.value = latest(p).name);
        if (n === latest(p).name) return;
        if (people().some((x) => x.id !== p.id && x.name.toLowerCase() === n.toLowerCase())) {
          name.value = latest(p).name;
          return toast(n + ' gibt es schon');
        }
        // in place: redrawing here would swallow a tap on „Einladen“ and drop a link that is shown
        void savePerson({ ...latest(p), name: n }).then(() => {
          title.textContent = n;
          name.setAttribute('aria-label', 'Name von ' + n);
          toast('Name geändert');
        });
      },
    });
    const kid = h('input', { type: 'checkbox', checked: !!p.kid, onchange: () => void savePerson({ ...latest(p), kid: kid.checked }).then(render) });
    const linkBox = h('div');
    const actions = h('div', { class: 'person-actions' });
    if (isOwner() && access && !mine) {
      if (has) {
        actions.append(
          h('button', { type: 'button', class: 'ghost', onclick: () => void inviteTo({ user_id: p.id }, linkBox) }, 'Link für weiteres Gerät'),
          confirmButton('Zugang entfernen', 'Wirklich entfernen?', () => void post('/api/members/remove', { user_id: p.id }).then((r) => (toast(r.ok ? p.name + ' hat keinen Zugang mehr' : 'Nicht möglich'), load()))),
        );
      } else actions.append(h('button', { type: 'button', class: 'primary', onclick: () => void inviteTo({ person_id: p.id, role: 'editor' }, linkBox) }, 'Einladen'));
    }
    // with access: take that away first
    if (!mine && (access ? !has : currentMode() !== 'server')) actions.append(confirmButton('Löschen', 'Wirklich löschen?', () => remove(latest(p))));
    return h(
      'details',
      { class: 'person-row', open: openId === p.id, 'data-id': p.id, ontoggle: (e: Event) => ((e.target as HTMLDetailsElement).open ? (openId = p.id) : openId === p.id && (openId = '')) },
      h('summary', null, title, h('small', null, [p.kid ? 'Kind' : '', state].filter(Boolean).join(' · '))),
      h('div', { class: 'person-edit' }, name, h('label', { class: 'switch' }, kid, 'Kind')),
      actions,
      linkBox,
    );
  }
  /** entries keep the person's id, so taking it back restores whose they are */
  const remove = (p: Person) =>
    void deletePerson(p.id).then(() => {
      render();
      toast(p.name + ' gelöscht', { label: 'Rückgängig', run: () => void savePerson(p).then(render) });
    });
  const latest = (p: Person) => people().find((x) => x.id === p.id) || p;

  function render(): void {
    clear(list);
    for (const p of people()) list.append(row(p));
    if (offline) list.append(h('p', { class: 'hint' }, 'Keine Verbindung: Personen lassen sich gerade nur anlegen und ändern.'));
  }
  render();
  void load();
  return h(
    'section',
    { class: 'card' },
    h('h2', null, 'Personen'),
    h(
      'p',
      { class: 'muted' },
      'Wer mitreist. Ein Zugang ist nicht nötig' +
        (isOwner() ? ' und geht auch später noch: Wer eingeladen ist, sieht und ändert alle Listen und Gegenstände. Der Link gilt einmal, 14 Tage lang.' : '.'),
    ),
    list,
    addForm((p) => ((openId = p.id), render())),
  );
}
