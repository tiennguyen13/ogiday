import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

/** Mở database và chạy migration. Truyền `null` để dùng database trong RAM. */
export function openDb(dataDir: string | null) {
  if (dataDir) mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const sqlite = new Database(dataDir ? join(dataDir, 'quiz.sqlite') : ':memory:');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: join(import.meta.dirname, 'migrations') });
  return Object.assign(db, { close: () => sqlite.close() });
}

export type Db = ReturnType<typeof openDb>;
