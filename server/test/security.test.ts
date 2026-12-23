// Hardening: records the app could not read, paths that try to get past the sign-in page, removing nobody.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp, createInvite, SESSION_COOKIE } from '../app.ts';
import { openDb } from '../db.ts';
import { invalidRecord } from '../records.ts';
import { SoftAuthenticator } from './authenticator.ts';

const ORIGIN = 'https://kofferklar.example.org';
const RP = 'kofferklar.example.org';
const clock = Date.parse('2026-11-01T10:00:00Z');
const db = openDb(':memory:');
const dir = mkdtempSync(join(tmpdir(), 'kk-static-'));
mkdirSync(join(dir, 'login'));
writeFileSync(join(dir, 'index.html'), 'APP');
writeFileSync(join(dir, 'login', 'index.html'), 'LOGIN');
const app = createApp({ db, origins: [ORIGIN], rpId: RP, now: () => clock, staticDir: dir });
let server: Server;
let port = 0;

before(async () => {
  server = createServer((req, res) => void app.handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  port = (server.address() as AddressInfo).port;
});
after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

/** a request with the path exactly as written (fetch would normalise it) */
function raw(path: string, cookie = ''): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode || 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function call(path: string, body: unknown, cookie: string) {
  const res = await fetch('http://127.0.0.1:' + port + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

async function person(name: string, role: string): Promise<{ cookie: string; id: string }> {
  const code = createInvite(db, { name, role, now: clock }).code;
  const dev = new SoftAuthenticator();
  const o = await call('/api/auth/register/options', { invite: code }, '');
  const cred = dev.register({ challenge: o.data.public_key.challenge, origin: ORIGIN, rpId: RP });
  const res = await fetch('http://127.0.0.1:' + port + '/api/auth/register/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ invite: code, challenge_id: o.data.challenge_id, credential: cred }),
  });
  const cookie = SESSION_COOKIE + '=' + (new RegExp(SESSION_COOKIE + '=([^;]*)').exec(res.headers.get('set-cookie') || '') as RegExpExecArray)[1];
  const me = await fetch('http://127.0.0.1:' + port + '/api/me', { headers: { Cookie: cookie } }).then((r) => r.json());
  return { cookie, id: me.user.id };
}

test('STATIC_DIR: encoded dot segments do not get past the sign-in page; bad encoding is 400, not 500', async () => {
  assert.equal((await raw('/login/')).body, 'LOGIN');
  assert.equal((await raw('/')).status, 401);
  for (const p of ['/login/%2e%2e%2findex.html', '/login/..%2findex.html', '/login/%2e%2e%5cindex.html', '/login/..%5Cindex.html', '/login/x%00', '/login/...%2findex.html']) {
    const r = await raw(p);
    assert.notEqual(r.body, 'APP', p);
    assert.equal(r.status, 404, p);
  }
  assert.equal((await raw('/%E0%A4%A')).status, 400);
  assert.equal((await raw('/login/%E0%A4%A')).status, 400);
});

const item = (id: string, data: Record<string, unknown> = {}) => ({
  store: 'items',
  id,
  updated: clock,
  data: { id, name: 'Kescher', category: 'Angeln', priority: 2, when: [['angeln']], unless: [], created: clock, ...data },
});
const trip = (id: string, data: Record<string, unknown> = {}) => ({
  store: 'trips',
  id,
  updated: clock,
  data: { id, title: 'Angeln', answers: { kind: 'ausflug', nights: 0, pick: { activities: ['angeln'] } }, checked: { a: true }, skipped: {}, created: clock, ...data },
});

test('records the app cannot read are not stored, the others still sync', async () => {
  const ed = await person('Schreiber', 'editor');
  let deep: unknown = 'x';
  for (let i = 0; i < 10; i++) deep = [deep];
  const bad = [
    { store: 'items', id: 'p1', updated: clock },
    item('p2', { when: undefined }),
    item('p3', { when: ['angeln'] }),
    item('p4', { unless: 'flug' }),
    item('p5', { name: 7 }),
    item('p6', { priority: 5 }),
    item('p7', { qty: { per: 'week' } }),
    item('p8', { extra: deep }),
    item('p9', { id: 'other' }),
    trip('p10', { checked: undefined }),
    trip('p11', { answers: { kind: 'urlaub', nights: 3 } }),
    trip('p12', { answers: { kind: 'urlaub', nights: 3, pick: { travel: 'flug' } } }),
    trip('p14', { touched: { a: 'gestern' } }),
    trip('p15', { touched: [1] }),
    trip('p16', { free: 'ja' }),
    item('p17', { future: 'x'.repeat(300 * 1024) }),
    { store: 'trips', id: 'p13', updated: clock, data: [] },
    item('p18', { who: 'alle' }),
    trip('p19', { people: 'mum' }),
    { store: 'people', id: 'p20', updated: clock, data: { id: 'p20', created: 1 } },
  ];
  const good = [
    item('g1'),
    item('g2', { qty: { per: 'night', every: 2, max: 8 }, note: 'Notiz', trip: 't9', future: { kept: true } }),
    item('g3', { note: null, qty: null }),
    trip('g4', { start: '2026-12-24', done: true, free: true, touched: { a: clock, '.title': clock } }),
    { store: 'items', id: 'g5', updated: clock, deleted: true },
    { store: 'people', id: 'g6', updated: clock, data: { id: 'g6', name: 'Samuel', kid: true, created: 1 } },
    item('g7', { who: ['g6'] }),
    trip('g8', { people: ['g6'] }),
  ];
  assert.deepEqual((await call('/api/records', { records: [...bad, ...good] }, ed.cookie)).data, { accepted: good.length, rejected: 0, invalid: bad.length });
  const all = await fetch('http://127.0.0.1:' + port + '/api/records', { headers: { Cookie: ed.cookie } }).then((r) => r.json());
  // everyone with an account is a person, too: those records come from the server
  assert.deepEqual(all.records.map((r: { id: string }) => r.id).filter((id: string) => /^[gp]\d+$/.test(id)).sort(), ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8']);
  assert.equal(all.records.find((r: { id: string }) => r.id === 'g2').data.future.kept, true);
  const logged = db.prepare("SELECT detail FROM audit WHERE event = 'records_invalid'").get() as { detail: string };
  assert.match(logged.detail, /^20, first items\/p1: no object$/);
  // the seed format and every field the app writes pass
  assert.equal(invalidRecord('items', 's-x', { id: 's-x', name: 'Socken', category: 'Kleidung', priority: 1, when: [['nacht']], unless: [], qty: { per: 'day', add: 1, max: 8 }, created: 1, updated: 2 }), '');
});

test('removing a person needs a valid, active person', async () => {
  const owner = await person('Chefin', 'owner');
  const other = await person('Gast', 'reader');
  assert.equal((await call('/api/members/remove', {}, owner.cookie)).status, 400);
  assert.equal((await call('/api/members/remove', { user_id: 42 }, owner.cookie)).status, 400);
  assert.equal((await call('/api/members/remove', { user_id: 'gibt-es-nicht' }, owner.cookie)).status, 404);
  assert.equal((await call('/api/members/remove', { user_id: owner.id }, owner.cookie)).status, 400);
  assert.equal((await call('/api/members/remove', { user_id: other.id }, owner.cookie)).status, 200);
  assert.equal((await call('/api/members/remove', { user_id: other.id }, owner.cookie)).status, 404);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'member_removed'").get()!.n, 1);
});
