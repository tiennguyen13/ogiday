import { asc, desc, eq, sql } from 'drizzle-orm';
import type { Question } from '../../shared/game.ts';
import type { GameDetail, GameSummary } from '../../shared/history.ts';
import type { Round } from '../game/game.ts';
import type { Db } from './index.ts';
import { upgradeQuestions } from './quizzes.ts';
import { gameAnswers, gamePlayers, games } from './schema.ts';

type NewGame = { id: string; title: string; questions: Question[]; startedAt: Date };

/** Ghi trọn một câu trong một transaction. Trận được tạo ở câu đầu tiên. */
export function saveRound(db: Db, game: NewGame, round: Round): void {
  db.transaction((tx) => {
    tx.insert(games).values(game).onConflictDoNothing().run();
    for (const p of round.players) {
      const totals = { score: p.score, correctMs: p.correctMs };
      tx.insert(gamePlayers)
        .values({ gameId: game.id, playerId: p.id, name: p.name, ...totals })
        .onConflictDoUpdate({ target: [gamePlayers.gameId, gamePlayers.playerId], set: totals })
        .run();
      tx.insert(gameAnswers)
        .values({
          gameId: game.id,
          playerId: p.id,
          questionIndex: round.index,
          optionId: p.optionId,
          correct: p.correct,
          points: p.points,
          ms: Math.round(p.ms),
        })
        .onConflictDoNothing()
        .run();
    }
  });
}

export function finishGame(db: Db, id: string, endedAt: Date): void {
  db.update(games).set({ endedAt }).where(eq(games.id, id)).run();
}

export function listGames(db: Db): GameSummary[] {
  return db
    .select({
      id: games.id,
      title: games.title,
      startedAt: games.startedAt,
      endedAt: games.endedAt,
      playerCount: db.$count(gamePlayers, eq(gamePlayers.gameId, games.id)),
      playedCount: sql<number>`(select coalesce(max(${gameAnswers.questionIndex}) + 1, 0)
        from ${gameAnswers} where ${gameAnswers.gameId} = ${games.id})`,
      questionCount: sql<number>`json_array_length(${games.questions})`,
    })
    .from(games)
    .orderBy(desc(games.startedAt))
    .all()
    .map((g) => ({ ...g, startedAt: g.startedAt.getTime(), endedAt: g.endedAt?.getTime() ?? null }));
}

export function getGame(db: Db, id: string): GameDetail | undefined {
  const game = db.select().from(games).where(eq(games.id, id)).get();
  if (!game) return undefined;
  const players = db
    .select()
    .from(gamePlayers)
    .where(eq(gamePlayers.gameId, id))
    .orderBy(desc(gamePlayers.score), asc(gamePlayers.correctMs))
    .all();
  const answers = db
    .select()
    .from(gameAnswers)
    .where(eq(gameAnswers.gameId, id))
    .orderBy(asc(gameAnswers.questionIndex))
    .all();
  const played = (answers.at(-1)?.questionIndex ?? -1) + 1;
  const byPlayer = Map.groupBy(answers, (answer) => answer.playerId);
  let rank = 0;
  return {
    id: game.id,
    title: game.title,
    startedAt: game.startedAt.getTime(),
    endedAt: game.endedAt?.getTime() ?? null,
    playerCount: players.length,
    playedCount: played,
    questionCount: game.questions.length,
    questions: upgradeQuestions(game.questions.slice(0, played)),
    players: players.map((p, i) => {
      const prev = players[i - 1];
      if (!prev || prev.score !== p.score || prev.correctMs !== p.correctMs) rank = i + 1;
      return {
        id: p.playerId,
        name: p.name,
        score: p.score,
        rank,
        answers: (byPlayer.get(p.playerId) ?? [])
          .map(({ questionIndex, optionId, correct, points, ms }) => ({
            questionIndex,
            optionId,
            correct,
            points,
            ms,
          })),
      };
    }),
  };
}

export function deleteGame(db: Db, id: string): void {
  db.delete(games).where(eq(games.id, id)).run();
}
