// People who travel along (store `people`). They exist without access; whoever is invited gets an account with the same
// id, so what was packed for them before stays theirs. Everyone with an account is a person, too.
import type { DatabaseSync } from 'node:sqlite';
import type { Person } from '../src/data/types.ts';
import { nextReceived } from './db.ts';

export function personRecord(db: DatabaseSync, id: string): Person | null {
  const row = db.prepare("SELECT json FROM records WHERE store = 'people' AND id = ? AND deleted = 0").get(id) as { json: string } | undefined;
  return row ? (JSON.parse(row.json) as Person | null) : null;
}

/** a person for every active account that never had one (also not a deleted one); returns the number added */
export function ensurePeople(db: DatabaseSync, now = Date.now()): number {
  const missing = db
    .prepare("SELECT id, name, created FROM users WHERE disabled = 0 AND NOT EXISTS (SELECT 1 FROM records r WHERE r.store = 'people' AND r.id = users.id) ORDER BY created")
    .all() as { id: string; name: string; created: number }[];
  let received = nextReceived(db, now);
  const put = db.prepare("INSERT INTO records (store, id, json, updated, received, deleted) VALUES ('people', ?, ?, ?, ?, 0)");
  for (const u of missing) put.run(u.id, JSON.stringify({ id: u.id, name: u.name, created: u.created, updated: now }), now, received++);
  return missing.length;
}
