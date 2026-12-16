import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Chỉ có một host, nên bảng này luôn có tối đa một dòng (id = 1). */
export const hostCredentials = sqliteTable('host_credentials', {
  id: integer().primaryKey(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

export const hostSessions = sqliteTable('host_sessions', {
  /** SHA-256 của token; token gốc chỉ nằm trong cookie. */
  tokenHash: text('token_hash').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
});
