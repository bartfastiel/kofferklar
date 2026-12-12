// Live connection (server/live.ts): who else is in the app and in which list, and a nudge to sync as soon as someone
// changed something. Only while the app is visible; without a connection the app works and syncs as before.
import { current } from './nav.ts';
import { account, currentMode, syncNow } from './sync.ts';

export interface Person {
  id: string;
  name: string;
  /** the trips this person has open (several with several devices) */
  at: string[];
}

let ws: WebSocket | null = null;
let people: Person[] = [];
let wait = 1000;
let timer = 0;
let onPeople: () => void = () => undefined;

/** everyone else who has the app open */
export const others = (): Person[] => people;
export const othersIn = (trip: string): Person[] => people.filter((p) => p.at.indexOf(trip) >= 0);

/** the trip on screen, also while something is added to it or its answers are changed */
export function tellPlace(): void {
  const { route, id } = current();
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ at: route === 'trip' || route === 'add' || route === 'answers' ? id : '' }));
}

function setPeople(list: Person[]): void {
  const me = account();
  const next = list.filter((p) => !me || p.id !== me.user.id);
  if (JSON.stringify(next) === JSON.stringify(people)) return;
  people = next;
  onPeople();
}

function connect(): void {
  clearTimeout(timer);
  if (ws || document.visibilityState !== 'visible') return;
  const s = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/ws');
  ws = s;
  s.onopen = () => {
    wait = 1000;
    tellPlace();
    // what happened while there was no connection
    void syncNow();
  };
  s.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as { here?: Person[]; changed?: boolean };
    if (m.here) setPeople(m.here);
    if (m.changed) void syncNow();
  };
  s.onclose = (e) => {
    if (ws !== s) return;
    ws = null;
    setPeople([]);
    // the session has ended: the sync finds out and goes to the sign-in page
    if (e.code === 4401) void syncNow();
    timer = window.setTimeout(connect, wait * (0.75 + Math.random() / 2));
    wait = Math.min(wait * 2, 30000);
  };
}

function disconnect(): void {
  clearTimeout(timer);
  const s = ws;
  ws = null;
  if (s) s.close();
  setPeople([]);
}

export function startLive(changed: () => void): void {
  if (currentMode() !== 'server') return;
  onPeople = changed;
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? connect() : disconnect()));
  // after a change of network the old connection may be dead without knowing it
  window.addEventListener('online', () => (disconnect(), connect()));
  connect();
}
