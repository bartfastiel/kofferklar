import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../db.ts';
import { ensurePeople, personRecord } from '../people.ts';

test('a database from before people keeps records, accounts and open invites; opening it again changes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kk-'));
  try {
    const file = join(dir, 'a.db');
    const old = openDb(file);
    old.exec(`ALTER TABLE invites DROP COLUMN person_id;
      INSERT INTO users (id, name, role, created) VALUES ('u', 'Kim', 'editor', 1);
      INSERT INTO invites (code_hash, role, name, created, expires) VALUES ('h', 'reader', 'Sam', 1, 2);
      INSERT INTO records VALUES ('trips', 't', '{"id":"t"}', 1, 9, 0)`);
    old.close();
    for (const added of [1, 0]) {
      const db = openDb(file);
      assert.equal(ensurePeople(db, 5), added);
      assert.equal(personRecord(db, 'u')?.name, 'Kim');
      assert.equal(db.prepare("SELECT json FROM records WHERE id = 't'").get()?.json, '{"id":"t"}');
      assert.equal(db.prepare("SELECT person_id FROM invites WHERE code_hash = 'h'").get()?.person_id, null);
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
