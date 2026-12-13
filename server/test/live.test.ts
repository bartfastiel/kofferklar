import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp, SESSION_COOKIE } from '../app.ts';
import { createHash } from 'node:crypto';
import { openDb } from '../db.ts';

const ORIGIN = 'https://kofferklar.example.org';
const db = openDb(':memory:');
const pushed: { auth: string; body: Record<string, unknown> }[] = [];
let app: ReturnType<typeof createApp>;
let server: Server;
let ntfy: Server;
let port = 0;

const listen = (s: Server) => new Promise<number>((r) => s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)));
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok());
};

before(async () => {
  ntfy = createServer(async (req, res) => {
    let s = '';
    for await (const c of req) s += c;
    pushed.push({ auth: String(req.headers.authorization), body: JSON.parse(s) });
    res.end('{}');
  });
  const ntfyPort = await listen(ntfy);
  app = createApp({ db, origins: [ORIGIN], rpId: 'kofferklar.example.org', push: { url: `http://127.0.0.1:${ntfyPort}`, token: 'secret', topic: 'kofferklar', quiet: 80 } });
  server = createServer((req, res) => void app.handle(req, res));
  server.on('upgrade', (req, sock) => app.upgrade(req, sock));
  port = await listen(server);
});
after(() => {
  app.close();
  server.close();
  ntfy.close();
});

function person(name: string, role: string): string {
  db.prepare('INSERT INTO users (id, name, role, created) VALUES (?, ?, ?, 0)').run(name, name, role);
  const token = 'token-' + name;
  db.prepare('INSERT INTO sessions (token_hash, user_id, created, last_used) VALUES (?, ?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), name, Date.now(), Date.now());
  return `${SESSION_COOKIE}=${token}`;
}

/** a client with the headers of a browser */
function connect(cookie: string, origin = ORIGIN) {
  const Client = WebSocket as unknown as new (url: string, opts: object) => WebSocket;
  const ws = new Client(`ws://127.0.0.1:${port}/api/ws`, { headers: { Cookie: cookie, Origin: origin } });
  const c = { ws, got: [] as { here?: { name: string; at: string[] }[]; changed?: boolean }[], code: 0 };
  ws.onmessage = (e) => c.got.push(JSON.parse(String(e.data)));
  ws.onclose = (e) => (c.code = e.code);
  ws.onerror = () => undefined;
  return c;
}
const here = (c: ReturnType<typeof connect>) => JSON.stringify((c.got.filter((m) => m.here).pop()?.here || []).map((p) => [p.name, ...p.at]).sort());

const upload = (cookie: string, records: object[]) =>
  fetch(`http://127.0.0.1:${port}/api/records`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie }, body: JSON.stringify({ records }) }).then((r) => r.json());

const daniel = person('Daniel', 'owner');
const anna = person('Anna', 'editor');
const trip = { id: 't1', title: 'Bruder', free: true, answers: { kind: '', nights: 0, pick: {} }, checked: {}, skipped: {}, created: 1 };
const entry = (id: string, name: string) => ({ store: 'items', id, updated: Date.now(), data: { id, name, category: 'Sonstiges', priority: 2, when: [], unless: [], trip: 't1', created: 1 } });

test('only with a session and from the own site', async () => {
  for (const c of [connect('x=1'), connect(daniel, 'https://evil.example')]) {
    await until(() => c.code !== 0);
    assert.equal(c.got.length, 0);
  }
});

test('presence: who is here and in which list; a nudge after a change; gone with the session', async () => {
  const a = connect(daniel);
  const b = connect(anna);
  await until(() => here(a) === '[["Anna"],["Daniel"]]');
  b.ws.send('{"at":"t1"}');
  b.ws.send('nonsense');
  await until(() => here(a) === '[["Anna","t1"],["Daniel"]]');
  await upload(anna, [{ store: 'trips', id: 't1', updated: 100, data: trip }]);
  await until(() => a.got.some((m) => m.changed));
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run('Anna');
  await fetch(`http://127.0.0.1:${port}/api/me`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: daniel }, body: '{"name":"Dani"}' });
  await until(() => b.code === 4401 && here(a) === '[["Dani"]]');
  a.ws.close();
  await until(() => a.code !== 0);
});

test('ticks of two people are merged on the server, also an older upload', async () => {
  await upload(daniel, [{ store: 'trips', id: 't1', updated: 300, data: { ...trip, checked: { x: true }, touched: { x: 300 } } }]);
  await upload(daniel, [{ store: 'trips', id: 't1', updated: 200, data: { ...trip, checked: { y: true }, touched: { y: 200 } } }]);
  const row = db.prepare("SELECT json, updated FROM records WHERE id = 't1'").get() as { json: string; updated: number };
  assert.deepEqual(JSON.parse(row.json).checked, { x: true, y: true });
  assert.equal(row.updated, 300);
});

test('push: new entries of others, collected, only while the owner is away', async () => {
  db.prepare('INSERT INTO sessions (token_hash, user_id, created, last_used) VALUES (?, ?, ?, ?)').run(createHash('sha256').update('token-Anna').digest('hex'), 'Anna', Date.now(), Date.now());
  await upload(daniel, [entry('d1', 'Eigenes')]);
  await upload(anna, [entry('a1', 'Regenschirm')]);
  await upload(anna, [entry('a2', 'Spiel'), { store: 'trips', id: 't1', updated: 400, data: { ...trip, checked: { a1: true }, touched: { a1: 400 } } }]);
  await until(() => pushed.length === 1);
  assert.equal(pushed[0].auth, 'Bearer secret');
  assert.equal(pushed[0].body.title, 'Anna: neu in „Bruder“');
  assert.equal(pushed[0].body.message, 'Regenschirm, Spiel');
  assert.equal(pushed[0].body.click, ORIGIN + '/#/r/t1');
  // the app is open: no message
  const a = connect(daniel);
  await until(() => a.got.length > 0);
  await upload(anna, [entry('a3', 'Wein')]);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(pushed.length, 1);
  a.ws.close();
});
