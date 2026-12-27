// Non-interactive local D1 migration helper for isolated development previews.
// Applies unapplied SQL files from ./migrations directly to the local Miniflare
// SQLite database under .cloudflare/state/v3/d1/miniflare-D1DatabaseObject/.

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(projectRoot, 'migrations');
const d1Dir = path.join(projectRoot, '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject');

if (!existsSync(d1Dir)) {
  console.error(`Local D1 directory not found: ${d1Dir}`);
  console.error('Start the local Vite Cloudflare dev server once (or run Miniflare) to initialize local state.');
  process.exit(1);
}

const sqliteFiles = readdirSync(d1Dir).filter(
  (name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite'
);

if (sqliteFiles.length === 0) {
  console.error(`No local D1 database file found in ${d1Dir}`);
  process.exit(1);
}

if (sqliteFiles.length > 1) {
  console.error(`Multiple local D1 database files found in ${d1Dir}: ${sqliteFiles.join(', ')}`);
  console.error('Specify which database to migrate using cf d1 migrations apply --local.');
  process.exit(1);
}

const sqlitePath = path.join(d1Dir, sqliteFiles[0]);
const db = new DatabaseSync(sqlitePath);

try {
  db.exec(
    'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);'
  );
  const applied = new Set(db.prepare('SELECT name FROM d1_migrations').all().map((row) => row.name));
  const files = readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec(sql);
    db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(file);
    count += 1;
  }

  console.log(`Applied ${count} migration(s) (${files.length} total) to ${sqliteFiles[0]}.`);
} finally {
  db.close();
}
