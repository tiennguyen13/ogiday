/**
 * Test tải: một server thật ở process riêng và nhiều người chơi qua WebSocket.
 * `pnpm test:load` chạy 100 người; `PLAYERS=200 pnpm test:load` để thử mức tối đa.
 * Mọi người chơi nằm chung một process, nên số đo được tính dư so với thực tế.
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { io, type Socket } from 'socket.io-client';
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  type HostClientEvents,
  type HostCommand,
  type HostServerEvents,
  type HostState,
  type PlayerClientEvents,
  type PlayerServerEvents,
  type PlayerView,
  type RoomAction,
} from '../../src/shared/game.ts';
import type { GameDetail, GameSummary } from '../../src/shared/history.ts';

const PLAYERS = Number(process.env.PLAYERS ?? 100);
if (!Number.isInteger(PLAYERS) || PLAYERS < 4 || PLAYERS > MAX_PLAYERS) {
  throw new Error(`PLAYERS phải từ 4 đến ${MAX_PLAYERS}.`);
}
const ROUNDS = 5;
const TARGET_MS = { answer: 50, broadcast: 200, rejoin: 2000, page: 1500 };
const PORT = 3230;
// Server gắn cổng IPv4. Dùng đúng địa chỉ để phép đo không phụ thuộc thứ tự IPv4/IPv6 của localhost.
const base = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), 'quiz-load-'));

const failures: string[] = [];
function expect(ok: boolean, message: string): void {
  if (!ok) failures.push(message);
}

function summary(label: string, times: number[], targetP95?: number): void {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (q: number) => sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)] ?? Infinity;
  const target = targetP95 ? `   mục tiêu p95 ≤ ${targetP95}` : '';
  console.log(
    `  ${label.padEnd(34)} p50 ${at(0.5).toFixed(1).padStart(6)}   p95 ${at(0.95).toFixed(1).padStart(6)}   max ${at(1).toFixed(1).padStart(6)} ms${target}`,
  );
  if (targetP95) expect(at(0.95) <= targetP95, `${label}: p95 ${at(0.95).toFixed(1)} ms vượt ${targetP95} ms`);
}

async function timed<T>(times: number[], action: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const result = await action();
  times.push(performance.now() - start);
  return result;
}

function within<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Quá 15 giây: ${what}`)), 15_000);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Trạng thái mới nhất của một kết nối, kèm cách chờ tới khi đúng điều kiện. */
class Watcher<T> {
  latest: T | null = null;
  receivedAt = 0;
  readonly #checks = new Set<() => void>();

  push(state: T): void {
    this.latest = state;
    this.receivedAt = performance.now();
    for (const check of this.#checks) check();
  }

  until(ready: (state: T) => boolean, what: string): Promise<T> {
    let check = () => {};
    const found = new Promise<T>((done) => {
      check = () => {
        if (this.latest !== null && ready(this.latest)) done(this.latest);
      };
      this.#checks.add(check);
      check();
    });
    return within(found, what).finally(() => this.#checks.delete(check));
  }
}

const socketOptions = { transports: ['websocket'], forceNew: true, reconnection: false };

class Player {
  readonly name: string;
  readonly views = new Watcher<PlayerView>();
  token = '';
  #socket!: Socket<PlayerServerEvents, PlayerClientEvents>;

  constructor(name: string) {
    this.name = name;
  }

  connect(): Promise<void> {
    this.#socket = io(`${base}/play`, {
      ...socketOptions,
      extraHeaders: { origin: base },
      auth: this.token ? { token: this.token } : {},
    });
    this.#socket.on('state', (view) => this.views.push(view));
    const connected = new Promise<void>((done, fail) => {
      this.#socket.on('connect', done);
      this.#socket.on('connect_error', fail);
    });
    return within(connected, `${this.name} kết nối`);
  }

  async join(pin: string): Promise<void> {
    const token = randomBytes(32).toString('hex');
    const ack = await within(this.#socket.emitWithAck('join', { pin, name: this.name, token }), 'vào phòng');
    if (!ack.ok) throw new Error(ack.error);
    this.token = ack.token;
  }

  async answer(optionIndex: number): Promise<void> {
    const question = this.views.latest?.question;
    const option = question?.options[optionIndex % question.options.length];
    if (!question || !option) throw new Error(`${this.name} chưa thấy đáp án`);
    const ack = await within(
      this.#socket.emitWithAck('answer', { questionId: question.id, optionId: option.id }),
      'xác nhận đáp án',
    );
    if (!ack.ok) throw new Error(ack.error);
  }

  /** Cắt thẳng kết nối như khi Wi-Fi rớt, không chào tạm biệt. */
  drop(): void {
    this.#socket.io.engine.close();
    this.views.latest = null;
  }

  close(): void {
    this.#socket.disconnect();
  }
}

/** Trang người chơi cùng script, style và font mà trang đó khai báo. */
async function loadPage(): Promise<void> {
  const html = await (await fetch(base)).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (assets.length === 0) throw new Error('Trang người chơi không có asset nào.');
  await Promise.all(
    assets.map(async (path) => {
      const res = await fetch(`${base}${path}`);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      await res.arrayBuffer();
    }),
  );
}

const server = spawn(process.execPath, ['src/server/main.ts'], {
  cwd: resolve(import.meta.dirname, '../..'),
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_PORT: '', PUBLIC_HOST: '' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let stopping = false;
server.once('exit', (code) => {
  if (stopping) return;
  console.error(`Server dừng giữa chừng, mã ${code}.`);
  process.exit(1);
});

/** RAM (MB) và tổng CPU giây đã dùng của server. Không có trên Windows. */
function usage(): { mb: number; cpu: number } | null {
  try {
    const [rss = '', time = ''] = execFileSync('ps', ['-o', 'rss=,time=', '-p', String(server.pid)])
      .toString()
      .trim()
      .split(/\s+/);
    return { mb: Number(rss) / 1024, cpu: time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) };
  } catch {
    return null;
  }
}

async function run(): Promise<void> {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
    if (up) break;
    if (i > 100) throw new Error('Server không khởi động.');
    await sleep(100);
  }
  const send = (path: string, cookie: string, body?: unknown) =>
    fetch(`${base}/api/host${path}`, {
      method: 'POST',
      headers: { origin: base, cookie },
      body: JSON.stringify(body ?? {}),
    });
  const setup = await send('/setup', '', { password: 'mat khau test tai' });
  const cookie = setup.headers.get('set-cookie')?.split(';')[0] ?? '';
  const quiz = (await (await send('/quizzes', cookie, {
    title: 'Test tải',
    questions: Array.from({ length: ROUNDS }, (_, q) => ({
      id: `q${q}`,
      kind: 'choice',
      text: `Câu hỏi số ${q + 1} `.padEnd(120, 'x'),
      options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: `Đáp án ${id}` })),
      correctId: 'a',
      timeLimit: 60,
      image: null,
    })),
  })).json()) as { id: string };

  const host: Socket<HostServerEvents, HostClientEvents> = io(`${base}/host`, {
    ...socketOptions,
    extraHeaders: { origin: base, cookie },
  });
  const states = new Watcher<HostState>();
  host.on('state', (state) => state && states.push(state));
  const command = async (c: Extract<HostCommand, { type: 'create' }> | RoomAction) => {
    const request: HostCommand = c.type === 'create' ? c : { ...c, roomId: states.latest?.roomId ?? '' };
    const ack = await within(host.emitWithAck('command', request), `lệnh ${c.type}`);
    if (!ack.ok) throw new Error(ack.error);
  };
  const advance = () => command({ type: 'advance', step: states.latest?.game.step ?? -1 });
  await command({ type: 'create', quizId: quiz.id });
  await command({ type: 'settings', settings: { ...DEFAULT_SETTINGS, autoAdvance: false } });
  const { pin } = await states.until(() => true, 'phòng mở');
  const players = Array.from({ length: PLAYERS }, (_, i) => new Player(`Người chơi ${i + 1}`));
  const everyone = <T>(action: (player: Player, index: number) => Promise<T>) =>
    Promise.all(players.map(action));
  const inPhase = (phase: string, round: number) =>
    everyone((p) =>
      p.views.until((v) => v.phase === phase && v.questionNumber === round, `${p.name} thấy ${phase} câu ${round}`),
    );

  console.log(`\n  ${PLAYERS} người chơi, ${ROUNDS} câu\n`);

  const page: number[] = [];
  await everyone(() => timed(page, loadPage));
  summary('Cùng tải trang người chơi', page, TARGET_MS.page);

  const join: number[] = [];
  await everyone((p) => timed(join, async () => { await p.connect(); await p.join(pin); }));
  await states.until((s) => s.game.players.length === PLAYERS, 'host thấy đủ người');
  summary('Cùng vào phòng', join, TARGET_MS.rejoin);

  const answers: number[] = [];
  const broadcast: number[] = [];
  const rejoin: number[] = [];
  const resent: number[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    await advance();
    await inPhase('intro', round);
    const start = performance.now();
    await advance();
    await inPhase('answering', round);
    for (const p of players) broadcast.push(p.views.receivedAt - start);

    const dropRound = round === 3;
    if (dropRound) {
      // Một nửa đã trả lời thì Wi-Fi của cả phòng rớt, rồi mọi người vào lại cùng lúc.
      const half = players.slice(0, PLAYERS / 2);
      await Promise.all(half.map((p, i) => timed(answers, () => p.answer(i))));
      const before = await everyone(async (p) => p.views.latest?.score);
      players.forEach((p) => p.drop());
      await states.until((s) => s.game.players.every((p) => !p.connected), 'host thấy mọi người rớt mạng');
      expect(states.latest?.game.phase === 'answering', 'Cả phòng rớt mạng làm câu hỏi tự đóng');
      await everyone((p) =>
        timed(rejoin, async () => {
          await p.connect();
          await p.views.until((v) => v.phase === 'answering', `${p.name} vào lại`);
        }),
      );
      players.forEach((p, i) => {
        expect(p.views.latest?.score === before[i], `${p.name} mất điểm sau khi vào lại`);
        expect((p.views.latest?.answeredId !== null) === i < half.length, `${p.name} sai trạng thái đáp án`);
      });
      await Promise.all(players.slice(half.length).map((p, i) => timed(resent, () => p.answer(half.length + i))));
    } else {
      // Dồn hết vào cùng một lúc: nặng hơn mọi trận thật.
      await everyone((p, i) => timed(answers, () => p.answer(i)));
    }
    await inPhase('reveal', round);
    const { game } = await states.until((s) => s.game.phase === 'reveal', 'host thấy kết quả');
    const total = Object.values(game.reveal?.counts ?? {}).reduce((a, b) => a + b, 0);
    expect(total === PLAYERS, `Câu ${round}: chỉ ghi nhận ${total}/${PLAYERS} đáp án`);
    await advance();
    if (round < ROUNDS) await inPhase('leaderboard', round);
  }
  await inPhase('podium', ROUNDS);
  summary('Xác nhận đáp án (cùng lúc)', answers, TARGET_MS.answer);
  summary('Hiện câu hỏi tới mọi máy', broadcast, TARGET_MS.broadcast);
  summary('Cả phòng rớt mạng rồi vào lại', rejoin, TARGET_MS.rejoin);
  summary('Trả lời sau khi vào lại', resent, TARGET_MS.answer);
  const used = usage();
  if (used) console.log(`\n  Server: ${used.mb.toFixed(0)} MB RAM, ${used.cpu.toFixed(1)} giây CPU cho cả trận`);

  const finalScores = new Map(players.map((p) => [p.name, p.views.latest?.score]));
  await command({ type: 'end' });
  const get = async <T>(path: string) =>
    (await (await fetch(`${base}/api/host${path}`, { headers: { cookie } })).json()) as T;
  const [saved] = await get<GameSummary[]>('/games');
  const detail = await get<GameDetail>(`/games/${saved?.id}`);
  expect(detail.players.length === PLAYERS, `Lịch sử chỉ có ${detail.players.length} người`);
  for (const p of detail.players) {
    expect(p.answers.length === ROUNDS, `${p.name}: lưu ${p.answers.length}/${ROUNDS} câu`);
    expect(p.score === finalScores.get(p.name), `${p.name}: điểm lưu khác điểm trên màn hình`);
  }

  players.forEach((p) => p.close());
  host.disconnect();
}

try {
  await run();
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error));
}
stopping = true;
if (server.exitCode === null) {
  server.kill('SIGTERM');
  await new Promise((done) => server.once('exit', done));
}
rmSync(dataDir, { recursive: true, force: true });

if (failures.length) {
  console.error(`\n  KHÔNG ĐẠT:\n${failures.slice(0, 10).map((f) => `  - ${f}`).join('\n')}`);
  if (failures.length > 10) console.error(`  … và ${failures.length - 10} lỗi khác`);
  process.exit(1);
}
console.log('\n  ĐẠT\n');
