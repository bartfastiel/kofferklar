// Entry: header, page per route, sync, service worker.
import type { Trip } from './data/types.ts';
import { others, startLive, tellPlace, type Person } from './live.ts';
import { current, lastTrip, link, rememberTrip } from './nav.ts';
import { plan } from './plan.ts';
import { blankList, item, items, people, reload, seedLocal, trip } from './state.ts';
import { hasPulled, initSync, onStatus, syncInfo, whenPulled } from './sync.ts';
import { clear, h, toast } from './ui/dom.ts';
import { keepPlace } from './ui/keep.ts';
import { homeView } from './views/home.ts';
import { addView, itemView } from './views/item.ts';
import { itemsView } from './views/items.ts';
import { listTitle, listView } from './views/list.ts';
import { settingsView } from './views/settings.ts';
import { tripView } from './views/trip.ts';
import { wizardView } from './views/wizard.ts';

const main = document.getElementById('main') as HTMLElement;
const top = document.getElementById('top') as HTMLElement;
const unsynced = h('p', { class: 'notice', role: 'status' }, 'Deine Packliste ist noch nicht geladen. Sie erscheint, sobald der Abgleich mit dem Server klappt.');
/** the first page is drawn (on a new device only after the first download or its time limit) */
let started = false;

/** the blank list that is open: a draft until its first entry */
let open: Trip | undefined;
let redrawList: () => void = () => undefined;

function title(): string {
  const { route, id, params } = current();
  if (route === 'add') return 'Etwas fehlt';
  if (route === 'trip' || route === 'answers') {
    const t = trip(id);
    return t ? t.title : '';
  }
  if (route === 'new') return 'Neue Reise';
  if (route === 'items') return 'Gegenstände';
  if (route === 'item') return id ? (item(id) || { name: '' }).name : params.get('trip') ? 'Etwas fehlt' : 'Neuer Gegenstand';
  if (route === 'settings') return 'Einstellungen';
  return '';
}

function back(): string {
  const { route, id, params } = current();
  if (route === 'answers' || route === 'add') return link('trip', id);
  if (route === 'settings' && params.get('trip')) return link('trip', params.get('trip') as string);
  if (route === 'item') return params.get('trip') ? link('trip', params.get('trip') as string) : link('items');
  return '#/';
}

/** someone else who has the app open; filled: in the same list */
function avatar(p: Person): HTMLElement {
  const { id } = current();
  const same = !!id && p.at.indexOf(id) >= 0;
  const t = p.at.map(trip).find((x) => !!x);
  const text = p.name + (same ? ' ist gerade auch in dieser Liste' : t ? ` ist gerade in „${t.title}“` : ' ist gerade in der App');
  const initials = p.name.split(/\s+/).map((w) => Array.from(w)[0] || '').slice(0, 2).join('').toUpperCase();
  return h('button', { type: 'button', class: 'avatar' + (same ? ' same' : ''), title: text, 'aria-label': text, onclick: () => toast(text) }, h('span', null, initials));
}

/** what the header on screen was drawn from */
let drawn = '';

function header(): void {
  const { route } = current();
  const info = syncInfo();
  // green: in sync with the server; grey: offline or not yet – everything saved on the device still works
  const live = !info.lastError && !!info.lastSync;
  // every sync comes through here: without news the header stays, and with it the focus and a tap under way
  const state = JSON.stringify([location.hash, title(), open ? (trip(open.id) || open).title : null, live, others(), others().map((p) => p.at.map((x) => trip(x)?.title))]);
  if (state === drawn) return;
  drawn = state;
  const focused = Array.from(top.children).find((el) => el === document.activeElement)?.getAttribute('aria-label');
  clear(top);
  const label = live ? 'Verbunden' : 'Offline – alles Gespeicherte ist da';
  if (route === 'home') top.appendChild(h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icon.svg', alt: '', width: 30, height: 30 }), 'Kofferklar'));
  else {
    top.appendChild(h('a', { class: 'icon-btn back', href: back(), 'aria-label': 'Zurück' }, '‹'));
    if (open) top.appendChild(listTitle(trip(open.id) || open));
    else top.appendChild(h(route === 'trip' ? 'h1' : 'span', { class: 'title' }, title()));
  }
  const { id } = current();
  const same = (p: Person) => Number(!!id && p.at.indexOf(id) >= 0);
  const people = others().slice().sort((a, b) => same(b) - same(a));
  for (const p of people.slice(0, 3)) top.appendChild(avatar(p));
  if (people.length > 3) top.appendChild(h('span', { class: 'muted' }, '+' + (people.length - 3)));
  top.appendChild(h('span', { class: 'sync-dot' + (live ? ' ok' : ''), title: label, role: 'img', 'aria-label': label }));
  top.appendChild(h('a', { class: 'icon-btn', href: link('settings'), 'aria-label': 'Einstellungen' }, '⚙'));
  if (focused) (Array.from(top.children).find((el) => el.getAttribute('aria-label') === focused) as HTMLElement | undefined)?.focus();
}

function show(): void {
  const place = current();
  const t = place.route === 'trip' ? trip(place.id) : undefined;
  open = place.route === 'list' ? blankList() : t && t.free ? t : undefined;
  if (t) rememberTrip(t.id);
  clear(main);
  header();
  const name = open ? (trip(open.id) || open).title : title();
  document.title = name ? name + ' – Kofferklar' : 'Kofferklar';
  document.body.dataset.route = place.route;
  if (place.route === 'new' || place.route === 'answers') wizardView(main, place.route === 'answers' ? place.id : '');
  else if (open) redrawList = listView(main, open);
  else if (place.route === 'trip') tripView(main, place.id);
  else if (place.route === 'add') addView(main, place.id);
  else if (place.route === 'items') itemsView(main);
  else if (place.route === 'item') itemView(main, place.id, place.params);
  else if (place.route === 'settings') settingsView(main);
  else homeView(main);
  // the first download has not worked yet: an empty list here is not the real one
  if (!hasPulled()) main.prepend(unsynced);
  window.scrollTo(0, 0);
  tellPlace();
}

/** the lines of the list on screen, to show what someone else has just changed */
function lines(): Map<string, string> {
  const t = current().route === 'trip' ? trip(current().id) : undefined;
  const out = new Map<string, string>();
  if (t) for (const s of plan(items(), t, people())) for (const l of s.lines) if (!l.skipped) out.set(l.key, l.item.name + (l.checked ? '\n1' : ''));
  return out;
}

/** opened without an address (from the home screen): straight to the list opened last, with the overview behind it */
function openLast(): void {
  const t = location.hash ? undefined : trip(lastTrip());
  if (!t || t.done) return;
  history.replaceState(null, '', '#/');
  history.pushState(null, '', link('trip', t.id));
}

let pressed = false;
window.addEventListener('pointerdown', () => (pressed = true), true);
for (const e of ['pointerup', 'pointercancel']) window.addEventListener(e, () => window.setTimeout(() => (pressed = false), 50), true);

/** redrawing now would swallow a tap, a word being typed or an open row */
function busy(): boolean {
  const a = document.activeElement;
  const typing = !!a && a.matches('input:not(.entry, .title, [type=checkbox]), textarea, select');
  return pressed || typing || !!main.querySelector('.row-actions:not([hidden])');
}

let later = 0;
/** after a sync or when someone comes or goes: overviews and lists only, never the configurator or a form */
function redraw(before: Map<string, string>): void {
  clearTimeout(later);
  const { route } = current();
  const gone = open && route === 'trip' && !trip(open.id);
  if (route !== 'home' && route !== 'items' && route !== 'trip') return;
  if (busy()) return void (later = window.setTimeout(() => redraw(before), 500));
  const y = window.scrollY;
  // a blank list redraws its entries only: the field keeps its focus and what is typed
  keepPlace(main, () => {
    if (open && !gone) {
      redrawList();
      quietHeader();
    } else show();
  });
  window.scrollTo(0, y);
  const after = lines();
  main.querySelectorAll<HTMLElement>('[data-id]').forEach((el) => {
    const id = el.dataset.id as string;
    if (before.size && after.has(id) && before.get(id) !== after.get(id)) el.classList.add('fresh');
  });
}

const refresh = () => {
  if (!started) return;
  const before = lines();
  void reload().then(() => redraw(before));
};

/** not while the name of a list is being typed */
function quietHeader(): void {
  if (!top.querySelector('input:focus')) header();
}
onStatus(() => {
  quietHeader();
  if (hasPulled()) unsynced.remove();
});
// catch up once the name is done; not at once, or a tap on a button in the header would miss
top.addEventListener('focusout', () => window.setTimeout(quietHeader, 300));
window.addEventListener('hashchange', () => started && show());

async function start(): Promise<void> {
  await initSync(refresh);
  header();
  await seedLocal();
  // a new device starts empty: wait for the first download (briefly) instead of showing an empty list that invites
  // entering everything again; after the time limit the app opens anyway and catches up once the sync works
  if (!hasPulled()) {
    clear(main);
    main.append(h('p', { class: 'empty', role: 'status' }, 'Deine Packliste wird geladen …'));
    await whenPulled(10000);
  }
  await reload();
  openLast();
  started = true;
  show();
  startLive(() => {
    quietHeader();
    if (current().route === 'home') redraw(new Map());
  });
}

start().catch((err) => {
  main.textContent = 'Der lokale Speicher ist nicht verfügbar (privates Fenster?): ' + String(err && err.message ? err.message : err);
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => undefined);
}
