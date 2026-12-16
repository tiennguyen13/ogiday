import { and, desc, eq } from 'drizzle-orm';
import type { Question, Quiz } from '../../shared/game.ts';
import { newId, unfinishedCount, type QuizSummary, type StoredQuiz } from '../../shared/quiz.ts';
import type { Db } from './index.ts';
import { quizzes } from './schema.ts';

/** Bổ sung trường có sau này cho câu hỏi lưu từ bản cũ. */
export const upgradeQuestions = (questions: Question[]): Question[] =>
  questions.map((q) => ({ ...q, multiplier: q.multiplier ?? 1 }));

export function listQuizzes(db: Db): QuizSummary[] {
  return db
    .select()
    .from(quizzes)
    .orderBy(desc(quizzes.updatedAt))
    .all()
    .map((q) => ({
      id: q.id,
      title: q.title,
      questionCount: q.questions.length,
      unfinishedCount: unfinishedCount(q.questions),
      updatedAt: q.updatedAt.getTime(),
    }));
}

export function getQuiz(db: Db, id: string): StoredQuiz | undefined {
  const quiz = db
    .select({
      id: quizzes.id,
      title: quizzes.title,
      questions: quizzes.questions,
      revision: quizzes.revision,
    })
    .from(quizzes)
    .where(eq(quizzes.id, id))
    .get();
  return quiz && { ...quiz, questions: upgradeQuestions(quiz.questions) };
}

export function createQuiz(db: Db, { title, questions }: Quiz): StoredQuiz {
  const quiz = { id: newId(), title, questions, revision: 1 };
  db.insert(quizzes)
    .values({ ...quiz, updatedAt: new Date() })
    .run();
  return quiz;
}

/** Trả về false nếu bộ này đã bị sửa hoặc xóa ở nơi khác kể từ `revision`. */
export function saveQuiz(db: Db, { id, title, questions, revision }: StoredQuiz): boolean {
  const result = db
    .update(quizzes)
    .set({ title, questions, revision: revision + 1, updatedAt: new Date() })
    .where(and(eq(quizzes.id, id), eq(quizzes.revision, revision)))
    .run();
  return result.changes === 1;
}

export function deleteQuiz(db: Db, id: string): void {
  db.delete(quizzes).where(eq(quizzes.id, id)).run();
}
