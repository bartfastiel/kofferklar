// Who is in the app right now and in which list, and a nudge when something changed (WebSocket /api/ws). No data goes
// through here: after a nudge the devices fetch through /api/records as always. Everything is in memory only.
//
//   client → server  {"at": "<trip id>" | ""}
//   server → client  {"here": [{"id", "name", "at": ["<trip id>", …]}]}   {"changed": true}
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { accept, reject, type Socket } from './ws.ts';

interface Person {
  userId: string;
  name: string;
  role: string;
}

interface Connection extends Person {
  req: IncomingMessage;
  at: string;
}

const PER_PERSON = 20;

export function createLive(origins: string[], session: (req: IncomingMessage) => Person | null) {
  const open = new Map<Socket, Connection>();
  let last = '';

  function here(): void {
    const people = new Map<string, { id: string; name: string; at: string[] }>();
    for (const c of open.values()) {
      const p = people.get(c.userId) || { id: c.userId, name: c.name, at: [] };
      if (c.at && p.at.indexOf(c.at) < 0) p.at.push(c.at);
      people.set(c.userId, p);
    }
    const msg = JSON.stringify({ here: Array.from(people.values()) });
    if (msg === last) return;
    last = msg;
    for (const s of open.keys()) s.send(msg);
  }

  /** closes connections whose session has ended and picks up new names */
  function recheck(): void {
    for (const [s, c] of Array.from(open)) {
      const now = session(c.req);
      if (now) c.name = now.name;
      else s.close(4401);
    }
    here();
  }
  const timer = setInterval(recheck, 30000);
  timer.unref();

  return {
    upgrade(req: IncomingMessage, sock: Duplex): void {
      sock.on('error', () => undefined);
      if (String(req.url).split('?')[0] !== '/api/ws') return reject(sock, 404, 'Not Found');
      // browsers send cookies along from any site: without this check a foreign page could listen
      if (origins.indexOf(String(req.headers.origin || '')) < 0) return reject(sock, 403, 'Forbidden');
      const person = session(req);
      if (!person) return reject(sock, 401, 'Unauthorized');
      if (Array.from(open.values()).filter((c) => c.userId === person.userId).length >= PER_PERSON) return reject(sock, 429, 'Too Many Requests');
      const s = accept(req, sock, 1024);
      if (!s) return;
      const c: Connection = { userId: person.userId, name: person.name, role: person.role, req, at: '' };
      open.set(s, c);
      s.onMessage = (text) => {
        let at: unknown;
        try {
          at = (JSON.parse(text) as { at?: unknown }).at;
        } catch {
          return;
        }
        if (typeof at !== 'string' || at.length > 100) return;
        c.at = at;
        here();
      };
      s.onClose = () => {
        open.delete(s);
        here();
      };
      last = '';
      here();
    },
    changed(): void {
      for (const s of open.keys()) s.send('{"changed":true}');
    },
    recheck,
    /** whether someone with this role has the app open */
    present: (role: string): boolean => Array.from(open.values()).some((c) => c.role === role),
    close(): void {
      clearInterval(timer);
      for (const s of Array.from(open.keys())) s.close(1001);
    },
  };
}
