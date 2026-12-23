import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp, createInvite, SESSION_COOKIE } from '../app.ts';
import { openDb } from '../db.ts';
import { insertItems, removeItem, seedIfEmpty, setWho } from '../seed.ts';
import { SoftAuthenticator } from './authenticator.ts';

const ORIGIN = 'https://kofferklar.example.org';
const RP = 'kofferklar.example.org';
let server: Server;
let base = '';
let clock = Date.parse('2026-11-01T10:00:00Z');
const db = openDb(':memory:');
const app = createApp({ db, origins: [ORIGIN], rpId: RP, now: () => clock });

before(async () => {
  server = createServer((req, res) => void app.handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});
after(() => server.close());

async function call(path: string, body?: unknown, cookie?: string, origin = ORIGIN) {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json', Origin: origin }), ...(cookie ? { Cookie: cookie } : {}), Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const set = res.headers.get('set-cookie') || '';
  const m = new RegExp(SESSION_COOKIE + '=([^;]*)').exec(set);
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null, cookie: m && m[1] ? `${SESSION_COOKIE}=${m[1]}` : undefined, headers: res.headers };
}

async function register(dev: SoftAuthenticator, code: string) {
  const o = await call('/api/auth/register/options', { invite: code });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  const cred = dev.register({ challenge: o.data.public_key.challenge, origin: ORIGIN, rpId: RP });
  return call('/api/auth/register/verify', { invite: code, challenge_id: o.data.challenge_id, credential: cred });
}

async function login(dev: SoftAuthenticator) {
  const o = await call('/api/auth/login/options', {});
  const cred = dev.login({ challenge: o.data.public_key.challenge, origin: ORIGIN, rpId: RP });
  return call('/api/auth/login/verify', { challenge_id: o.data.challenge_id, credential: cred });
}

async function person(name: string, role: string) {
  const dev = new SoftAuthenticator();
  const r = await register(dev, createInvite(db, { name, role }).code);
  assert.equal(r.status, 200);
  const me = await call('/api/me', undefined, r.cookie);
  return { dev, cookie: r.cookie as string, id: me.data.user.id as string };
}

test('invite → passkey → session → logout → sign in again', async () => {
  const { code } = createInvite(db, { name: 'Daniel', role: 'owner' });
  assert.deepEqual((await call('/api/invites/info', { invite: code })).data, { name: 'Daniel', role: 'owner', new_device: false });
  const dev = new SoftAuthenticator();
  const r = await register(dev, code);
  assert.equal(r.status, 200);
  const me = await call('/api/me', undefined, r.cookie);
  assert.equal(me.data.user.name, 'Daniel');
  assert.equal(me.data.user.role, 'owner');
  assert.equal((await call('/api/auth/check', undefined, r.cookie)).status, 204);
  await call('/api/auth/logout', {}, r.cookie);
  assert.equal((await call('/api/me', undefined, r.cookie)).status, 401);
  const l = await login(dev);
  assert.equal(l.status, 200);
  assert.equal((await call('/api/me', undefined, l.cookie)).data.user.name, 'Daniel');
  assert.equal((await call('/api/auth/register/options', { invite: code })).data.error.code, 'invite_invalid');
  // second device for the same person
  const second = createInvite(db, { userId: me.data.user.id });
  assert.equal((await call('/api/invites/info', { invite: second.code })).data.new_device, true);
  const t = await register(new SoftAuthenticator('ed25519'), second.code);
  assert.equal((await call('/api/me', undefined, t.cookie)).data.user.id, me.data.user.id);
  assert.equal((await call('/api/me', undefined, t.cookie)).data.user.role, 'owner');
});

test('attacks are rejected; nothing is reachable without a session', async () => {
  const { dev } = await person('Ziel', 'reader');
  const other = new SoftAuthenticator();
  other.credentialId = dev.credentialId;
  assert.equal((await login(other)).data.error.code, 'passkey_rejected');
  const o = await call('/api/auth/login/options', {});
  const wrong = dev.login({ challenge: o.data.public_key.challenge, origin: 'https://evil.example', rpId: RP });
  assert.equal((await call('/api/auth/login/verify', { challenge_id: o.data.challenge_id, credential: wrong })).status, 401);
  dev.flags = 0x01;
  assert.equal((await login(dev)).status, 401);
  assert.equal((await call('/api/auth/login/options', {}, undefined, 'https://evil.example')).data.error.code, 'bad_origin');
  assert.equal((await call('/api/records')).status, 401);
  assert.equal((await call('/api/members')).status, 401);
  const page = await fetch(base + '/api/auth/check', { headers: { Accept: 'text/html', 'X-Forwarded-Uri': '/#/s/x' }, redirect: 'manual' });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get('location'), '/login/?next=%2F%23%2Fs%2Fx');
  assert.equal((await call('/api/health')).headers.get('x-robots-tag'), 'noindex, nofollow');
  const old = createInvite(db, { name: 'Spät', now: clock - 15 * 86400000 });
  assert.equal((await call('/api/auth/register/options', { invite: old.code })).data.error.code, 'invite_invalid');
});

const item = (id: string, name: string) => ({ store: 'items', id, updated: clock, data: { id, name, category: 'Sonstiges', priority: 2, when: [], unless: [], created: clock } });

test('roles: editors write items and trips, readers only read; the newer change wins', async () => {
  const ed = await person('Daniel', 'editor');
  const kid = await person('Ben', 'reader');
  const trip = { store: 'trips', id: 't1', updated: clock, data: { id: 't1', title: 'Angeln', answers: { kind: 'ausflug', nights: 0, pick: {} }, checked: {}, skipped: {}, created: clock } };
  assert.deepEqual((await call('/api/records', { records: [item('i1', 'Kescher'), trip] }, ed.cookie)).data, { accepted: 2, rejected: 0, invalid: 0 });
  assert.deepEqual((await call('/api/records', { records: [item('i2', 'Unfug')] }, kid.cookie)).data, { accepted: 0, rejected: 1, invalid: 0 });
  const older = { ...item('i1', 'Alt'), updated: clock - 1 };
  assert.deepEqual((await call('/api/records', { records: [older] }, ed.cookie)).data, { accepted: 0, rejected: 0, invalid: 0 });
  assert.equal((await call('/api/records', { records: [{ store: 'songs', id: 'x', updated: clock, data: {} }] }, ed.cookie)).status, 400);
  const all = await call('/api/records', undefined, kid.cookie);
  assert.deepEqual(all.data.records.filter((r: { store: string }) => r.store !== 'people').map((r: { id: string }) => r.id).sort(), ['i1', 't1']);
  assert.equal(all.data.records.find((r: { id: string }) => r.id === 'i1').data.name, 'Kescher');
  assert.equal((await call('/api/records?since=' + all.data.cursor, undefined, kid.cookie)).data.records.length, 0);
});


test('invites from the app: owner only; removing a person ends their access', async () => {
  const owner = await person('Oma', 'owner');
  const reader = await person('Leser', 'reader');
  assert.equal((await call('/api/invites', { name: 'X' }, reader.cookie)).status, 403);
  const inv = await call('/api/invites', { name: 'Neu', role: 'editor' }, owner.cookie);
  assert.equal(inv.status, 200);
  assert.ok(inv.data.link.startsWith(ORIGIN + '/login/?invite='));
  const members = await call('/api/members', undefined, owner.cookie);
  assert.ok(members.data.members.some((m: { name: string }) => m.name === 'Leser'));
  assert.equal((await call('/api/members/remove', { user_id: reader.id }, reader.cookie)).status, 403);
  assert.equal((await call('/api/members/remove', { user_id: reader.id }, owner.cookie)).status, 200);
  assert.equal((await call('/api/records', undefined, reader.cookie)).status, 401);
  assert.equal((await login(reader.dev)).status, 401);
  assert.equal((await call('/api/me', { name: '  Opa  ' }, owner.cookie)).data.name, 'Opa');
});


const human = (id: string, name: string) => ({ store: 'people', id, updated: clock, data: { id, name, created: clock } });
const people = async (cookie: string) =>
  new Map((await call('/api/records', undefined, cookie)).data.records.filter((r: { store: string; deleted: boolean }) => r.store === 'people' && !r.deleted).map((r: { id: string; data: { name: string } }) => [r.id, r.data.name]));

test('people: with or without access; an invited person keeps their id, a revoked one can come back', async () => {
  const owner = await person('Papa', 'owner');
  assert.equal((await people(owner.cookie)).get(owner.id), 'Papa');
  await call('/api/records', { records: [human('p-sam', 'Samuel'), human('p-jon', 'Jonathan')] }, owner.cookie);
  // no access yet, and nothing to remove
  assert.ok(!(await call('/api/members', undefined, owner.cookie)).data.members.some((m: { id: string }) => m.id === 'p-sam'));

  // two years later
  const today = clock;
  clock += 2 * 365 * 86400000;
  const back = await login(owner.dev);
  const boss = back.cookie as string;
  const link = async (body: object, cookie = boss) => {
    const r = await call('/api/invites', body, cookie);
    return { status: r.status, code: r.data.link ? (new URL(r.data.link).searchParams.get('invite') as string) : '' };
  };
  assert.equal((await link({ person_id: 'nobody' })).status, 404);
  const first = await link({ person_id: 'p-sam', role: 'editor' });
  const second = await link({ person_id: 'p-sam', role: 'editor' });
  assert.deepEqual((await call('/api/invites/info', { invite: first.code })).data, { name: 'Samuel', role: 'editor', new_device: false });
  const dev = new SoftAuthenticator();
  const sam = await register(dev, first.code);
  assert.deepEqual((await call('/api/me', undefined, sam.cookie)).data.user, { id: 'p-sam', name: 'Samuel', role: 'editor' });
  // in already: other links for the person are void, and a new one needs to be a device link
  assert.equal((await call('/api/auth/register/options', { invite: second.code })).status, 404);
  assert.equal((await link({ person_id: 'p-sam' })).status, 409);
  assert.equal((await link({ person_id: 'p-jon' }, sam.cookie)).status, 403);

  // one name for person and account, whichever is changed
  await call('/api/records', { records: [{ ...human('p-sam', 'Sam'), updated: clock + 1 }] }, boss);
  assert.equal((await call('/api/me', undefined, sam.cookie)).data.user.name, 'Sam');
  await call('/api/me', { name: 'Sami' }, sam.cookie);
  assert.equal((await people(boss)).get('p-sam'), 'Sami');

  // access ends, the person stays; invited again, the old passkey stays dead
  const open = await link({ person_id: 'p-jon' });
  await call('/api/members/remove', { user_id: 'p-sam' }, boss);
  assert.equal((await call('/api/me', undefined, sam.cookie)).status, 401);
  assert.equal((await people(boss)).get('p-sam'), 'Sami');
  const again = await register(new SoftAuthenticator(), (await link({ person_id: 'p-sam', role: 'reader' })).code);
  assert.deepEqual((await call('/api/me', undefined, again.cookie)).data.user, { id: 'p-sam', name: 'Sami', role: 'reader' });
  assert.equal((await login(dev)).status, 401);

  // deleted before the link was used
  await call('/api/records', { records: [{ store: 'people', id: 'p-jon', updated: clock + 1, deleted: true }] }, boss);
  assert.equal((await call('/api/auth/register/options', { invite: open.code })).status, 404);
  clock = today;
});

test('a planted person record never turns an invite into a link for an existing account', async () => {
  const owner = await person('Chef', 'owner');
  const editor = await person('Gast', 'editor');
  await call('/api/records', { records: [{ ...human(owner.id, 'Jonathan'), updated: clock + 5 }] }, editor.cookie);
  assert.equal((await call('/api/invites', { person_id: owner.id, role: 'editor' }, owner.cookie)).status, 409);
});

test('for whom an item is can be set on the server', () => {
  const d = openDb(':memory:');
  seedIfEmpty(d, clock);
  const get = () => JSON.parse((d.prepare("SELECT json FROM records WHERE id = 's-rasierer'").get() as { json: string }).json);
  setWho(d, get(), ['p1'], clock);
  assert.deepEqual(get().who, ['p1']);
  setWho(d, get(), [], clock);
  assert.equal(get().who, undefined);
});

test('starter list: written once into an empty database, never twice, deleted items stay deleted', () => {
  const d = openDb(':memory:');
  const n = seedIfEmpty(d, clock);
  assert.ok(n > 150, String(n));
  assert.equal(seedIfEmpty(d, clock), 0);
  d.prepare("UPDATE records SET deleted = 1 WHERE id = 's-zahnbuerste'").run();
  assert.equal(insertItems(d, [{ id: 's-zahnbuerste', name: 'Zahnbürste', category: 'Bad & Hygiene', priority: 1, when: [['nacht']], unless: [] }], clock), 0);
  const row = d.prepare("SELECT json FROM records WHERE id = 's-zahnbuerste'").get() as { json: string };
  assert.deepEqual(JSON.parse(row.json).when, [['nacht']]);
  const stored = () => d.prepare("SELECT json, deleted, updated, received FROM records WHERE id = 's-zahnbuerste'").get() as Record<string, number | string>;
  const before = stored();
  removeItem(d, 's-zahnbuerste', clock);
  assert.equal(stored().deleted, 1);
  assert.equal(stored().json, 'null');
  assert.ok(stored().updated > before.updated && stored().received > before.received);
});

test('sign-in attempts without a session are limited per address', async () => {
  const d = openDb(':memory:');
  const a = createApp({ db: d, origins: [ORIGIN], rpId: RP, now: () => clock });
  const srv = createServer((req, res) => void a.handle(req, res));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const url = 'http://127.0.0.1:' + (srv.address() as AddressInfo).port + '/api/auth/login/options';
  const hit = () => fetch(url, { method: 'POST', headers: { Origin: ORIGIN } }).then((r) => r.status);
  for (let i = 0; i < 60; i++) assert.equal(await hit(), 200);
  assert.equal(await hit(), 429);
  srv.close();
});

test('a change from the far future does not win forever; removed people lose their open invites', async () => {
  const ed = await person('Zukunft', 'owner');
  const future = { ...item('f1', 'Zukunft'), updated: 1e300 };
  assert.equal((await call('/api/records', { records: [future] }, ed.cookie)).data.accepted, 1);
  const row = db.prepare("SELECT updated FROM records WHERE id = 'f1'").get() as { updated: number };
  assert.ok(row.updated <= clock + 86400000);
  const other = await person('Geht', 'editor');
  const inv = await call('/api/invites', { user_id: other.id }, ed.cookie);
  assert.equal(inv.status, 200);
  await call('/api/members/remove', { user_id: other.id }, ed.cookie);
  const code = new URL(inv.data.link).searchParams.get('invite');
  assert.equal((await call('/api/invites/info', { invite: code })).data.error.code, 'invite_invalid');
});

test('optional sign-on through a portal: first link with the own passkey, then without; sessions end after 12 hours', async () => {
  let answer: unknown = { sub: 'portal-person', name: 'Daniel' };
  const asked: Record<string, string>[] = [];
  const tokens = createServer(async (req, res) => {
    let s = '';
    for await (const c of req) s += c;
    asked.push(JSON.parse(s));
    res.writeHead(answer ? 200 : 400).end(JSON.stringify(answer));
  });
  await new Promise<void>((r) => tokens.listen(0, '127.0.0.1', () => r()));
  const portal = { url: 'https://portal.example.org', tokenUrl: 'http://127.0.0.1:' + (tokens.address() as AddressInfo).port + '/token', clientId: 'kofferklar' };
  const withPortal = createApp({ db, origins: [ORIGIN], rpId: RP, portal, now: () => clock });
  const srv = createServer((req, res) => void withPortal.handle(req, res));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const at = 'http://127.0.0.1:' + (srv.address() as AddressInfo).port;
  const get = async (path: string, cookie = '') => {
    const res = await fetch(at + path, { headers: { Cookie: cookie }, redirect: 'manual' });
    await res.arrayBuffer();
    return { status: res.status, location: res.headers.get('location'), set: res.headers.getSetCookie() };
  };
  const start = async (cookie = '') => {
    const r = await get('/api/portal/start', cookie);
    return { r, flow: String(r.set[0]).split(';')[0], state: new URL(r.location as string, at).searchParams.get('state') };
  };
  const sessionOf = (set: string[]) => set.find((c) => c.startsWith(SESSION_COOKIE + '='));
  try {
    const { dev, cookie, id } = await person('Pia', 'editor');

    // unknown person, no session: no access, off to the passkey
    let f = await start();
    assert.ok(f.r.location?.startsWith('https://portal.example.org/authorize?client_id=kofferklar&'));
    let back = await get('/api/portal/callback?code=c&state=' + f.state, f.flow);
    assert.equal(back.location, '/login/?next=%2Fapi%2Fportal%2Fstart');
    assert.equal(sessionOf(back.set), undefined);

    // with the own session the link is made; the session itself stays
    f = await start(cookie);
    back = await get('/api/portal/callback?code=c&state=' + f.state, cookie + '; ' + f.flow);
    assert.equal(back.location, '/');
    assert.equal(sessionOf(back.set), undefined);
    assert.equal((await get('/api/portal/start', cookie)).location, '/', 'already signed in');

    // from now on without the passkey of this app, for 12 hours
    f = await start();
    back = await get('/api/portal/callback?code=c&state=' + f.state, f.flow);
    assert.equal(back.location, '/');
    const fresh = String(sessionOf(back.set));
    assert.match(fresh, /HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=43200/);
    const c = fresh.split(';')[0];
    assert.equal((await call('/api/me', undefined, c)).data.user.id, id);
    clock += 12 * 3600 * 1000;
    assert.equal((await call('/api/me', undefined, c)).status, 401);
    assert.equal((await call('/api/me', undefined, cookie)).status, 200, 'the own session still lasts 90 days');

    // a foreign state never reaches the portal; a refused code gives no session
    const before = asked.length;
    f = await start();
    assert.equal((await get('/api/portal/callback?code=c&state=foreign', f.flow)).location, '/login/');
    assert.equal((await get('/api/portal/callback?code=c&state=' + f.state)).location, '/login/');
    assert.equal(asked.length, before);
    answer = null;
    back = await get('/api/portal/callback?code=c&state=' + f.state, f.flow);
    assert.equal(back.location, '/login/');
    assert.equal(sessionOf(back.set), undefined);

    // a disabled person stays out, even with a valid answer
    answer = { sub: 'portal-person', name: 'Daniel' };
    db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(id);
    f = await start();
    back = await get('/api/portal/callback?code=c&state=' + f.state, f.flow);
    assert.equal(back.location, '/login/');
    assert.equal(sessionOf(back.set), undefined);
    assert.equal((await login(dev)).status, 401);

    // without configuration the routes do not exist
    assert.equal((await call('/api/portal/start')).status, 404);
  } finally {
    srv.close();
    tokens.close();
    srv.closeAllConnections();
    tokens.closeAllConnections();
  }
});
