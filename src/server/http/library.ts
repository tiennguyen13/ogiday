import { Hono } from 'hono';
import { templateCsv, toCsv } from '../../shared/csv.ts';
import type { Question } from '../../shared/game.ts';
import type { GameDetail } from '../../shared/history.ts';
import { TITLE_MAX } from '../../shared/quiz.ts';
import type { Config } from '../config.ts';
import { deleteGame, getGame, listGames } from '../db/history.ts';
import type { Db } from '../db/index.ts';
import { createQuiz, deleteQuiz, getQuiz, listQuizzes, saveQuiz } from '../db/quizzes.ts';
import { sampleQuiz } from '../game/sample-quiz.ts';
import { ImageError, missingImage, saveImage } from '../media.ts';
import { quizBody, quizUpdate } from '../quiz-schema.ts';

const INVALID = { error: 'Dữ liệu bộ câu hỏi không hợp lệ.' };
const MISSING = { error: 'Không tìm thấy. Có thể đã bị xóa ở nơi khác.' };

/** Mọi route ở đây đều nằm sau kiểm tra đăng nhập trong app.ts. */
export function libraryRoutes(config: Config, db: Db, isGameInUse: (id: string) => boolean) {
  const checkImages = async (questions: Question[]) => {
    const number = await missingImage(config.dataDir, questions);
    return number === undefined ? null : { error: `Ảnh ở câu ${number} không còn. Hãy chọn lại hoặc bỏ ảnh.` };
  };
  return new Hono()
    .get('/quizzes', (c) => c.json(listQuizzes(db)))
    .post('/quizzes', async (c) => {
      const body = quizBody.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(INVALID, 400);
      const error = await checkImages(body.data.questions);
      return error ? c.json(error, 422) : c.json(createQuiz(db, body.data), 201);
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
      const error = await checkImages(body.data.questions);
      if (!error && saveQuiz(db, { id: quizId, ...body.data })) {
        return c.json({ revision: body.data.revision + 1 });
      }
      const current = getQuiz(db, quizId);
      if (!current) return c.json(MISSING, 404);
      if (error && current.revision === body.data.revision) return c.json(error, 422);
      return c.json({ error: 'Bộ này vừa được sửa ở tab khác.' }, 409);
    })
    .post('/quizzes/:id/copy', async (c) => {
      const quiz = getQuiz(db, c.req.param('id'));
      if (!quiz) return c.json(MISSING, 404);
      const error = await checkImages(quiz.questions);
      if (error) return c.json(error, 422);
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
      const id = c.req.param('id');
      if (isGameInUse(id)) {
        return c.json({ error: 'Trận này đang chơi hoặc đang lưu kết quả. Hãy thử lại sau.' }, 409);
      }
      deleteGame(db, id);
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
