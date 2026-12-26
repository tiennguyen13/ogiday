import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { getGame, saveRound } from '../../src/server/db/history.ts';
import { openDb } from '../../src/server/db/index.ts';
import { createQuiz } from '../../src/server/db/quizzes.ts';
import { Game } from '../../src/server/game/game.ts';
import { removeOrphanImages } from '../../src/server/media.ts';
import type { Question } from '../../src/shared/game.ts';
import { newQuestion, type QuizSummary, type StoredQuiz } from '../../src/shared/quiz.ts';

const HOST = 'localhost:3000';
const dataDirs: string[] = [];
afterEach(() => dataDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

async function setup() {
  const db = openDb(null);
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-data-'));
  dataDirs.push(dataDir);
  let address = '127.0.0.1';
  const app = createApp({ ...loadConfig({}), dataDir }, db, () => address);
  let cookie = '';
  const request = (method: string, path: string, body?: unknown, from = '127.0.0.1') => {
    address = from;
    return app.request(path, {
      method,
      headers: { host: HOST, cookie, origin: `http://${HOST}` },
      ...(body !== undefined && {
        body: body instanceof Uint8Array ? body : JSON.stringify(body),
      }),
    } as RequestInit);
  };
  const api = (method: string, path: string, body?: unknown) => request(method, `/api/host${path}`, body);
  const signIn = async () => {
    const res = await api('POST', '/setup', { password: 'mật khẩu rất dài' });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
  };
  return { db, dataDir, request, api, signIn };
}

const finished = (): Question => {
  const q = newQuestion();
  q.text = 'Hỏi?';
  q.options.forEach((o, i) => (o.text = `Đáp án ${i}`));
  q.correctId = q.options[1]?.id ?? '';
  return q;
};

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  t = await setup();
  await t.signIn();
});

it('mọi API đều cần đăng nhập', async () => {
  const fresh = await setup();
  for (const [method, path] of [
    ['GET', '/quizzes'],
    ['POST', '/quizzes'],
    ['POST', '/quizzes/sample'],
    ['PUT', '/quizzes/x'],
    ['DELETE', '/quizzes/x'],
    ['POST', '/media'],
    ['GET', '/games'],
    ['GET', '/games/x'],
    ['GET', '/games/x/results.csv'],
    ['DELETE', '/games/x'],
  ] as const) {
    const body = method === 'GET' ? undefined : {};
    expect((await fresh.api(method, path, body)).status, `${method} ${path}`).toBe(401);
  }
});

describe('bộ câu hỏi', () => {
  it('tạo, sửa, nhân bản, xóa', async () => {
    const draft = { title: 'Công ty', questions: [newQuestion(), finished()] };
    const created = (await (await t.api('POST', '/quizzes', draft)).json()) as StoredQuiz;
    expect(created.revision).toBe(1);
    const list = async () => (await (await t.api('GET', '/quizzes')).json()) as QuizSummary[];
    expect(await list()).toMatchObject([{ title: 'Công ty', questionCount: 2, unfinishedCount: 1 }]);

    const path = `/quizzes/${created.id}`;
    const changed = { title: 'Mới', questions: [finished()], revision: 1 };
    expect(await (await t.api('PUT', path, changed)).json()).toEqual({ revision: 2 });
    expect(await (await t.api('GET', path)).json()).toMatchObject({ title: 'Mới', revision: 2 });

    expect((await t.api('POST', `${path}/copy`)).status).toBe(201);
    expect((await list()).map((q) => q.title).sort()).toEqual(['Mới', 'Mới (bản sao)']);
    expect((await t.api('DELETE', path)).status).toBe(204);
    expect((await t.api('GET', path)).status).toBe(404);
    expect(await list()).toHaveLength(1);
  });

  it('không ghi đè khi bộ đã được sửa ở tab khác', async () => {
    const quiz = createQuiz(t.db, { title: 'A', questions: [] });
    const save = (title: string) =>
      t.api('PUT', `/quizzes/${quiz.id}`, { title, questions: [], revision: 1 });
    expect((await save('Tab 1')).status).toBe(200);
    expect((await save('Tab 2')).status).toBe(409);
    expect(await (await t.api('GET', `/quizzes/${quiz.id}`)).json()).toMatchObject({ title: 'Tab 1' });
  });

  it('đọc và lưu được bộ câu hỏi từ bản cũ chưa có hệ số', async () => {
    const { multiplier, ...old } = finished();
    expect(multiplier).toBe(1);
    const quiz = createQuiz(t.db, { title: 'Cũ', questions: [old as Question] });
    const path = `/quizzes/${quiz.id}`;
    const loaded = (await (await t.api('GET', path)).json()) as StoredQuiz;
    expect(loaded.questions[0]?.multiplier).toBe(1);
    expect((await t.api('PUT', path, { title: 'Cũ', questions: [old], revision: 1 })).status).toBe(200);
  });

  it('từ chối dữ liệu sai cấu trúc', async () => {
    const q = finished();
    for (const bad of [
      { title: '', questions: [] },
      { title: 'A', questions: [{ ...q, options: q.options.slice(0, 1) }] },
      { title: 'A', questions: [{ ...q, text: 'x'.repeat(201) }] },
      { title: 'A', questions: [{ ...q, timeLimit: 1 }] },
      { title: 'A', questions: [{ ...q, image: { id: '../../etc/passwd', alt: '' } }] },
      { title: 'A', questions: [{ ...q, multiplier: 10 }] },
      { title: 'A', questions: [q, q] },
      { title: 'A', questions: [{ ...q, kind: 'boolean' }] },
      null,
    ]) {
      expect((await t.api('POST', '/quizzes', bad)).status).toBe(400);
    }
  });
});

describe('ảnh', () => {
  const photo = (width = 3000) =>
    sharp({ create: { width, height: 1000, channels: 3, background: 'red' } })
      .withExif({ IFD0: { Copyright: 'bí mật' } })
      .jpeg()
      .toBuffer();

  it('thu nhỏ, đổi sang WebP, bỏ metadata, và người chơi trong LAN xem được', async () => {
    const res = await t.api('POST', '/media', new Uint8Array(await photo()));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const served = await t.request('GET', `/media/${id}.webp`, undefined, '192.168.1.50');
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/webp');
    const meta = await sharp(Buffer.from(await served.arrayBuffer())).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 1600 });
    expect(meta.exif).toBeUndefined();
  });

  it('từ chối SVG, file giả ảnh và file quá lớn', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>1</script></svg>';
    for (const bytes of [Buffer.from(svg), Buffer.from('không phải ảnh'), Buffer.alloc(0)]) {
      expect((await t.api('POST', '/media', new Uint8Array(bytes))).status).toBe(415);
    }
    expect((await t.api('POST', '/media', new Uint8Array(5 * 1024 * 1024 + 1))).status).toBe(413);
    expect(existsSync(join(t.dataDir, 'uploads'))).toBe(false);
  });

  it('không tạo, nhân bản hoặc ghi đè bộ câu hỏi khi ảnh tham chiếu đã mất', async () => {
    const image = { id: 'a'.repeat(24), alt: '' };
    const quiz = { title: 'Bộ có ảnh', questions: [{ ...finished(), image }] };
    expect((await t.api('POST', '/quizzes', quiz)).status).toBe(422);
    const existing = createQuiz(t.db, quiz);
    const url = `/quizzes/${existing.id}`;
    expect((await t.api('POST', `${url}/copy`)).status).toBe(422);
    const edit = { ...quiz, title: 'Bản đang sửa', revision: existing.revision };
    const blocked = await t.api('PUT', url, edit);
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toMatchObject({ error: expect.stringContaining('câu 1') });
    expect(await (await t.api('GET', url)).json()).toMatchObject({ title: quiz.title, revision: existing.revision });
    const repaired = { ...edit, questions: [{ ...finished(), image: null }] };
    expect((await t.api('PUT', url, repaired)).status).toBe(200);
    expect((await t.api('PUT', url, edit)).status).toBe(409);
  });

  it('không phục vụ file ngoài thư mục ảnh', async () => {
    for (const path of ['/media/../quiz.sqlite', '/media/..%2fquiz.sqlite', '/media/x.webp']) {
      expect((await t.request('GET', path)).status).toBe(404);
    }
  });

  it('dọn ảnh cũ không còn dùng, giữ ảnh đang dùng và ảnh mới', async () => {
    const upload = async () =>
      ((await (await t.api('POST', '/media', new Uint8Array(await photo(50)))).json()) as { id: string }).id;
    const [used, old, fresh] = [await upload(), await upload(), await upload()];
    createQuiz(t.db, { title: 'A', questions: [{ ...finished(), image: { id: used, alt: '' } }] });
    const dir = join(t.dataDir, 'uploads');
    for (const id of [used, old]) utimesSync(join(dir, `${id}.webp`), 0, 0);
    expect(await removeOrphanImages(t.db, t.dataDir, () => false)).toBe(0);
    expect(existsSync(join(dir, `${old}.webp`))).toBe(true);
    expect(await removeOrphanImages(t.db, t.dataDir)).toBe(1);
    expect(readdirSync(dir).sort()).toEqual([`${used}.webp`, `${fresh}.webp`].sort());
  });
});

describe('lịch sử', () => {
  const play = () => {
    const q = finished();
    const player = { score: 900, correctMs: 10, points: 900, ms: 10.4, correct: true };
    saveRound(
      t.db,
      { id: 'g', title: 'Trận', questions: [q, finished()], startedAt: new Date(2026, 0, 2, 1, 30) },
      {
        index: 0,
        players: [
          { ...player, id: 'p', name: '=cmd()', optionId: q.correctId },
          { id: 'q', name: 'Bình', score: 0, correctMs: 0, points: 0, ms: 0, correct: false, optionId: null },
        ],
      },
    );
  };

  it('xếp hạng giống trận live khi thời gian đúng chỉ lệch dưới một mili giây', async () => {
    let now = 0;
    const q = { ...finished(), timeLimit: null };
    const quiz = { title: 'Trận', questions: [q] };
    const game = new Game(quiz, { now: () => now });
    game.addPlayer('a', 'An');
    game.addPlayer('b', 'Bình');
    game.advance(game.step);
    game.advance(game.step);
    now = 100.1;
    game.answer('a', q.id, q.correctId);
    now = 100.2;
    game.answer('b', q.id, q.correctId);
    const round = game.round;
    if (!round) throw new Error('Thiếu kết quả câu hỏi');
    const liveRanks = [...game.playerViews().values()].map(({ name, rank }) => ({ name, rank }));
    expect(liveRanks).toEqual([{ name: 'An', rank: 1 }, { name: 'Bình', rank: 1 }]);
    saveRound(t.db, { ...quiz, id: 'g', startedAt: new Date() }, round);
    expect(getGame(t.db, 'g')?.players.map(({ name, rank }) => ({ name, rank }))).toEqual(liveRanks);
    const csv = await (await t.api('GET', '/games/g/results.csv')).text();
    expect(csv).toContain('\r\n1,An,1000,');
    expect(csv).toContain('\r\n1,Bình,1000,');
  });

  it('xuất kết quả ra CSV, vô hiệu hóa tên giống công thức', async () => {
    play();
    const res = await t.api('GET', '/games/g/results.csv');
    expect(res.headers.get('content-disposition')).toContain('ket-qua-2026-01-02.csv');
    const lines = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()).split('\r\n');
    expect(lines).toEqual([
      '﻿Hạng,Tên,Điểm,Số câu đúng,Câu 1: Hỏi?',
      ',Đáp án đúng,,,Đáp án 1',
      "1,'=cmd(),900,1,Đáp án 1",
      '2,Bình,0,0,(không trả lời)',
      '',
    ]);
  });

  it('xóa trận thì xóa luôn người chơi và đáp án', async () => {
    play();
    expect(getGame(t.db, 'g')?.players).toHaveLength(2);
    expect(await (await t.api('GET', '/games')).json()).toMatchObject([
      { playerCount: 2, playedCount: 1, questionCount: 2 },
    ]);
    await t.api('DELETE', '/games/g');
    expect(getGame(t.db, 'g')).toBeUndefined();
    play();
    expect(getGame(t.db, 'g')?.players[0]?.answers).toHaveLength(1);
  });
});
