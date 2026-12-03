/**
 * Applies the SQL files in db/migrations, once each, in filename order.
 *
 *   node --env-file=.env scripts/migrate.ts          # apply what is pending
 *   node --env-file=.env scripts/migrate.ts --dry    # say what would run
 *
 * Until now there was no runner: 001_staff_identity.sql was applied by hand and
 * nothing recorded that it had been. That works exactly once, and then nobody
 * can answer "is this table there yet" without opening the database. The ledger
 * below is the whole point -- `schema_migrations` is what makes a second
 * migration safe to add.
 *
 * Every statement in these files is written CREATE ... IF NOT EXISTS, so a file
 * that somehow runs twice is harmless. That is belt and braces on top of the
 * ledger, not a substitute for it: a future ALTER TABLE will not have that
 * property, and the ledger is what will protect it.
 */
import { createClient } from '@libsql/client';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');
const dry = process.argv.includes('--dry');

const url = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;
if (!url || !authToken) {
  console.error('TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set — run with `node --env-file=.env`.');
  process.exit(1);
}

const db = createClient({ url, authToken });

await db.execute(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name       TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL DEFAULT (unixepoch())
  )
`);

const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
const applied = new Set(
  (await db.execute('SELECT name FROM schema_migrations')).rows.map((r) => String(r.name))
);

const pending = files.filter((f) => !applied.has(f));

if (!pending.length) {
  console.log(`up to date — ${files.length} migration(s), all applied`);
  process.exit(0);
}

console.log(`${pending.length} pending:\n${pending.map((f) => `  ${f}`).join('\n')}\n`);

if (dry) {
  console.log('--dry: nothing was applied');
  process.exit(0);
}

for (const file of pending) {
  const sql = await readFile(join(DIR, file), 'utf8');
  // executeMultiple rather than splitting on ';' ourselves — a semicolon inside
  // a string literal or a trigger body would make naive splitting produce
  // syntactically valid nonsense, which is the worst way for this to fail.
  await db.executeMultiple(sql);
  await db.execute({
    sql: 'INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)',
    args: [file],
  });
  console.log(`applied ${file}`);
}

console.log(`\ndone — ${pending.length} applied`);
