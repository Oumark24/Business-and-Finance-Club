// Shared SQLite test runtime for sandbox integration tests.
// Implements the D1-shaped db port used by the sandbox server services:
//   batch([{ sql, params }]) -> atomic all-or-nothing execution
//   get(sql, params)         -> first row or undefined
//   all(sql, params)         -> all rows
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadMigration(name) {
  return readFileSync(path.join(root, 'migrations', name), 'utf8');
}

export function createNodeSqliteDb({ migrations = [] } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const migration of migrations) {
    sqlite.exec(loadMigration(migration));
  }
  return {
    sqlite,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        for (const { sql, params = [] } of statements) {
          sqlite.prepare(sql).run(...params);
        }
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    }
  };
}
