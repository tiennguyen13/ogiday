import { foreignKey, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Question } from '../../shared/game.ts';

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

/**
 * Câu hỏi nằm trong một cột JSON vì luôn được đọc và lưu nguyên bộ. `revision` tăng mỗi lần
 * lưu, để hai tab cùng sửa không ghi đè lên nhau.
 */
export const quizzes = sqliteTable('quizzes', {
  id: text().primaryKey(),
  title: text().notNull(),
  questions: text({ mode: 'json' }).$type<Question[]>().notNull(),
  revision: integer().notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** `questions` là bản sao lúc chơi, nên sửa hay xóa bộ câu hỏi không làm sai lịch sử. */
export const games = sqliteTable('games', {
  id: text().primaryKey(),
  title: text().notNull(),
  questions: text({ mode: 'json' }).$type<Question[]>().notNull(),
  startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
  endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
});

export const gamePlayers = sqliteTable(
  'game_players',
  {
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    playerId: text('player_id').notNull(),
    name: text().notNull(),
    score: integer().notNull(),
    correctMs: integer('correct_ms').notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.playerId] })],
);

export const gameAnswers = sqliteTable(
  'game_answers',
  {
    gameId: text('game_id').notNull(),
    playerId: text('player_id').notNull(),
    questionIndex: integer('question_index').notNull(),
    optionId: text('option_id'),
    correct: integer({ mode: 'boolean' }).notNull(),
    points: integer().notNull(),
    ms: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.playerId, t.questionIndex] }),
    foreignKey({
      columns: [t.gameId, t.playerId],
      foreignColumns: [gamePlayers.gameId, gamePlayers.playerId],
    }).onDelete('cascade'),
  ],
);
