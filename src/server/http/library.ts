import { Hono } from 'hono';
import { z } from 'zod';
import { templateCsv, toCsv } from '../../shared/csv.ts';
import { MULTIPLIERS, type Question } from '../../shared/game.ts';
import type { GameDetail } from '../../shared/history.ts';
import {
  ALT_MAX,
  ANSWER_MAX,
  OPTIONS_MAX,
  OPTIONS_MIN,
  QUESTION_MAX,
  QUESTIONS_MAX,
  TIME_MAX,
  TIME_MIN,
  TITLE_MAX,
} from '../../shared/quiz.ts';
import type { Config } from '../config.ts';
import { deleteGame, getGame, listGames } from '../db/history.ts';
import type { Db } from '../db/index.ts';
import { createQuiz, deleteQuiz, getQuiz, listQuizzes, saveQuiz } from '../db/quizzes.ts';
import { sampleQuiz } from '../game/sample-quiz.ts';
import { ImageError, MEDIA_ID, saveImage } from '../media.ts';

const id = z.string().min(1).max(64);

/** Cho phép nội dung trống vì đây là bản đang soạn. Cấu trúc thì phải luôn đúng. */
const question: z.ZodType<Question> = z
  .object({
    id,
    kind: z.enum(['choice', 'boolean']),
    text: z.string().max(QUESTION_MAX),
    options: z
      .array(z.object({ id, text: z.string().max(ANSWER_MAX) }))
      .min(OPTIONS_MIN)
      .max(OPTIONS_MAX),
    correctId: z.string().max(64),
    timeLimit: z.number().int().min(TIME_MIN).max(TIME_MAX).nullable(),
    multiplier: z.literal(MULTIPLIERS).default(1),
    image: z.object({ id: z.string().regex(MEDIA_ID), alt: z.string().max(ALT_MAX) }).nullable(),
  })
  .refine((q) => new Set(q.options.map((o) => o.id)).size === q.options.length)
  .refine((q) => q.kind === 'choice' || q.options.length === 2);

const quizBody = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX),
  questions: z
    .array(question)
    .max(QUESTIONS_MAX)
    .refine((list) => new Set(list.map((q) => q.id)).size === list.length),
});
const quizUpdate = quizBody.extend({ revision: z.number().int().positive() });

const INVALID = { error: 'Dữ liệu bộ câu hỏi không hợp lệ.' };
const MISSING = { error: 'Không tìm thấy. Có thể đã bị xóa ở nơi khác.' };

/** Mọi route ở đây đều nằm sau kiểm tra đăng nhập trong app.ts. */
export function libraryRoutes(config: Config, db: Db) {
  return new Hono()
    .get('/quizzes', (c) => c.json(listQuizzes(db)))
    .post('/quizzes', async (c) => {
      const body = quizBody.safeParse(await c.req.json().catch(() => null));
      return body.success ? c.json(createQuiz(db, body.data), 201) : c.json(INVALID, 400);
    })
    .post('/quizzes/sample', (c) => c.json(createQuiz(db, sampleQuiz), 201))
    .get('/quizzes/:id', (c) => {
      const quiz = getQuiz(db, c.req.param('id'));
      return quiz ? c.json(quiz) : c.json(MISSING, 404);
    })
    .put('/quizzes/:id', async (c) => {
      const body = quizUpdate.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(INVALID, 400);
      const quizId = c.req.param('id');
      if (saveQuiz(db, { id: quizId, ...body.data })) {
        return c.json({ revision: body.data.revision + 1 });
      }
      return getQuiz(db, quizId)
        ? c.json({ error: 'Bộ này vừa được sửa ở tab khác. Hãy tải lại trang.' }, 409)
        : c.json(MISSING, 404);
    })
    .post('/quizzes/:id/copy', (c) => {
      const quiz = getQuiz(db, c.req.param('id'));
      if (!quiz) return c.json(MISSING, 404);
      const title = `${quiz.title.slice(0, TITLE_MAX - 10)} (bản sao)`;
      return c.json(createQuiz(db, { title, questions: quiz.questions }), 201);
    })
    .delete('/quizzes/:id', (c) => {
      deleteQuiz(db, c.req.param('id'));
      return c.body(null, 204);
    })
    .post('/media', async (c) => {
      try {
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        return c.json({ id: await saveImage(config.dataDir, bytes) }, 201);
      } catch (error) {
        if (error instanceof ImageError) return c.json({ error: error.message }, 415);
        throw error;
      }
    })
    .get('/template.csv', (c) => csv(c.body.bind(c), 'mau-cau-hoi.csv', templateCsv()))
    .get('/games', (c) => c.json(listGames(db)))
    .get('/games/:id', (c) => {
      const game = getGame(db, c.req.param('id'));
      return game ? c.json(game) : c.json(MISSING, 404);
    })
    .get('/games/:id/results.csv', (c) => {
      const game = getGame(db, c.req.param('id'));
      if (!game) return c.json(MISSING, 404);
      // Ngày theo giờ của máy host, dạng 2026-12-31. toISOString sẽ lệch ngày vì dùng UTC.
      const day = new Date(game.startedAt).toLocaleDateString('sv');
      return csv(c.body.bind(c), `ket-qua-${day}.csv`, resultsCsv(game));
    })
    .delete('/games/:id', (c) => {
      deleteGame(db, c.req.param('id'));
      return c.body(null, 204);
    });
}

function csv(
  body: (data: string, status: 200, headers: Record<string, string>) => Response,
  filename: string,
  content: string,
): Response {
  return body(content, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
}

/** Mỗi dòng là một người chơi, mỗi câu một cột ghi đáp án đã chọn. */
export function resultsCsv({ questions, players }: GameDetail): string {
  return toCsv([
    ['Hạng', 'Tên', 'Điểm', 'Số câu đúng', ...questions.map((q, i) => `Câu ${i + 1}${q.multiplier > 1 ? ` (x${q.multiplier})` : ''}: ${q.text}`)],
    [
      '',
      'Đáp án đúng',
      '',
      '',
      ...questions.map((q) => q.options.find((o) => o.id === q.correctId)?.text ?? ''),
    ],
    ...players.map((p) => [
      p.rank,
      p.name,
      p.score,
      p.answers.filter((a) => a.correct).length,
      ...questions.map((q, i) => {
        const answer = p.answers.find((a) => a.questionIndex === i);
        return q.options.find((o) => o.id === answer?.optionId)?.text ?? '(không trả lời)';
      }),
    ]),
  ]);
}
