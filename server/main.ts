// Kofferklar backend: sign-in, sessions, sync, invites. Runs behind Caddy.
//
// Environment:
//   ORIGIN        allowed address(es), comma separated; the first is the main address (passkey RP ID = its host name)
//   DATA_DIR      directory for kofferklar.db (default ./data)
//   PORT          default 8080
//   TRUST_PROXY   1 = client IP from the last X-Forwarded-For entry (behind Caddy)
//   PORTAL_URL, PORTAL_TOKEN_URL, PORTAL_CLIENT_ID   optional sign-on through a portal (server/portal.ts); all or none
//   NTFY_URL, NTFY_TOKEN, NTFY_TOPIC   optional push to the owner's phone (server/push.ts)
//   STATIC_DIR    development and tests only: serve dist/ with the same access check as Caddy
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { ensurePeople } from './people.ts';
import { portalFromEnv } from './portal.ts';
import { pushFromEnv } from './push.ts';
import { seedIfEmpty } from './seed.ts';

const origins = (process.env.ORIGIN || 'http://localhost:8080').split(',').map((s) => s.trim()).filter(Boolean);
const dataDir = process.env.DATA_DIR || 'data';
mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, 'kofferklar.db'));
const seeded = seedIfEmpty(db);
if (seeded) console.log(`Starter list: ${seeded} items`);
ensurePeople(db);
const app = createApp({
  db,
  origins,
  rpId: new URL(origins[0]).hostname,
  trustProxy: process.env.TRUST_PROXY === '1',
  portal: portalFromEnv(process.env),
  push: pushFromEnv(process.env),
  staticDir: process.env.STATIC_DIR || undefined,
});
const port = Number(process.env.PORT || 8080);
const server = createServer((req, res) => void app.handle(req, res));
server.on('upgrade', (req, sock) => app.upgrade(req, sock));
server.listen(port, () => console.log(`Kofferklar backend on :${port}, origin ${origins.join(', ')}`));
const stop = () => {
  app.close();
  server.close(() => (db.close(), process.exit(0)));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
