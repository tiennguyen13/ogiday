import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import Database from 'better-sqlite3';
import { io, Manager, type ManagerOptions, type Socket, type SocketOptions } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { getGame, listGames } from '../../src/server/db/history.ts';
import { openDb, type Db } from '../../src/server/db/index.ts';
import { createQuiz, deleteQuiz } from '../../src/server/db/quizzes.ts';
import { lanAddresses } from '../../src/server/http/network.ts';
import { attachRealtime, CONNECTION_LIMITS } from '../../src/server/realtime/index.ts';
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  type Ack,
  type HostClientEvents,
  type HostServerEvents,
  type HostState,
  type PlayerClientEvents,
  type PlayerServerEvents,
  type PlayerView,
  type Quiz,
  type HostCommand,
  type RoomAction,
} from '../../src/shared/game.ts';

type HostSocket = Socket<HostServerEvents, HostClientEvents>;
type PlayerSocket = Socket<PlayerServerEvents, PlayerClientEvents>;

const quiz: Quiz = {
  title: 'Thử',
  questions: ['1', '2'].map((id) => ({
    id,
    kind: 'choice',
    text: `Câu ${id}`,
    options: ['a', 'b'].map((o) => ({ id: o, text: o })),
    correctId: 'a',
    timeLimit: 20,
    multiplier: 1,
    image: null,
  })),
};

let server: Server;
let realtime: ReturnType<typeof attachRealtime>;
let base: string;
let cookie: string;
let quizId: string;
let db: Db;
let sockets: Socket[];
let dataDir: string | undefined;

async function startGameServer() {
  quizId = createQuiz(db, quiz).id;
  const config = loadConfig({});
  const app = createApp(config, db, undefined, (id) => realtime.isGameInUse(id));
  server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }) as Server;
  realtime = attachRealtime(server, {
    config,
    db,
    pinAttempts: 3,
    settings: { introSeconds: 0.02, autoAdvance: false },
  });
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const res = await fetch(`${base}/api/host/setup`, {
    method: 'POST',
    headers: { origin: base },
    body: JSON.stringify({ password: 'mật khẩu rất dài' }),
  });
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
}

beforeEach(async () => {
  sockets = [];
  db = openDb(null);
  await startGameServer();
});

afterEach(async () => {
  sockets.forEach((s) => s.disconnect());
  await realtime.close();
  db.close();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  dataDir = undefined;
});

function open(namespace: string, options: Partial<ManagerOptions & SocketOptions> = {}): Socket {
  const socket = io(base + namespace, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { origin: base },
    ...options,
  });
  sockets.push(socket);
  return socket;
}

/** Giữ trạng thái mới nhất và cho phép chờ tới khi thỏa điều kiện. */
function track<T>(socket: Socket) {
  let latest: T | undefined;
  const waiters = new Set<() => void>();
  socket.on('state', (state: T) => {
    latest = state;
    waiters.forEach((check) => check());
  });
  return (ready: (state: T) => boolean) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(check);
        reject(new Error(`Quá lâu. Trạng thái cuối: ${JSON.stringify(latest)}`));
      }, 3000);
      const check = () => {
        if (latest === undefined || !ready(latest)) return;
        clearTimeout(timer);
        waiters.delete(check);
        resolve(latest);
      };
      waiters.add(check);
      check();
    });
}

async function openHost() {
  const socket: HostSocket = open('/host', { extraHeaders: { origin: base, cookie } });
  const until = track<HostState | null>(socket);
  expect(await socket.emitWithAck('command', { type: 'create', quizId })).toEqual({ ok: true });
  const state = await until((s) => s !== null);
  if (!state) throw new Error('Thiếu phòng');
  const command = (c: Extract<HostCommand, { type: 'create' }> | RoomAction) =>
    socket.emitWithAck('command', c.type === 'create' ? c : { ...c, roomId: state.roomId });
  const next = async () => {
    const current = await until((s) => s !== null);
    return command({ type: 'advance', step: current?.game.step ?? -1 });
  };
  const inPhase = (phase: string) => until((s) => s?.game.phase === phase);
  return { socket, until, command, next, inPhase, pin: state.pin, roomId: state.roomId };
}

async function openPlayer(pin: string, name: string) {
  const socket: PlayerSocket = open('/play');
  const until = track<PlayerView>(socket);
  const joined = await socket.emitWithAck('join', { pin, name, token: randomBytes(32).toString('hex') });
  const inPhase = (phase: string) => until((s) => s.phase === phase);
  return { socket, until, inPhase, joined, token: joined.ok ? joined.token : '' };
}

const outcome = (socket: Socket) =>
  new Promise<string>((resolve) => {
    // Báo rõ thay vì treo tới hết giờ của cả test.
    setTimeout(() => resolve('timeout'), 3000);
    socket.on('connect', () => resolve('connected'));
    socket.on('connect_error', (error) => resolve(error.message));
  });

describe('quyền truy cập', () => {
  it('host cần phiên đăng nhập', async () => {
    expect(await outcome(open('/host'))).toBe('unauthorized');
  });

  it('từ chối kết nối từ trang khác hoặc thiếu Origin', async () => {
    const foreign = open('/play', { extraHeaders: { origin: 'http://evil.example' } });
    const missing = open('/play', { extraHeaders: {} });
    expect(await outcome(foreign)).toBe('websocket error');
    expect(await outcome(missing)).toBe('websocket error');
  });

  it('đăng xuất thì kết nối host đang mở mất quyền ngay', async () => {
    const host = await openHost();
    await fetch(`${base}/api/host/logout`, { method: 'POST', headers: { origin: base, cookie } });
    await expect(host.command({ type: 'lock', locked: true })).rejects.toThrow('disconnected');
    expect(await outcome(open('/host', { extraHeaders: { origin: base, cookie } }))).toBe('unauthorized');
  });

  it('tab host khác không nhận thêm trạng thái sau khi đăng xuất', async () => {
    const host = await openHost();
    const states: unknown[] = [];
    host.socket.on('state', (state) => states.push(state));
    const closed = new Promise((resolve) => host.socket.on('disconnect', resolve));
    await fetch(`${base}/api/host/logout`, { method: 'POST', headers: { origin: base, cookie } });
    await openPlayer(host.pin, 'An');
    expect(await closed).toBe('io server disconnect');
    expect(states).toEqual([]);
  });

  it('chặn dò PIN, kể cả khi cuối cùng nhập đúng', async () => {
    const { pin } = await openHost();
    const wrong = pin === '000000' ? '000001' : '000000';
    for (let i = 0; i < 3; i++) expect((await openPlayer(wrong, 'A')).joined.ok).toBe(false);
    expect((await openPlayer(pin, 'A')).joined).toMatchObject({
      ok: false,
      error: expect.stringContaining('quá nhiều lần'),
    });
  });

  it('từ chối dữ liệu sai dạng và không làm server chết', async () => {
    const { pin } = await openHost();
    const { socket } = await openPlayer(pin, 'A');
    const raw = socket as unknown as Socket;
    for (const bad of [null, 42, {}, { questionId: {}, optionId: [] }]) {
      expect(await raw.emitWithAck('answer', bad)).toMatchObject({ ok: false });
    }
    raw.emit('answer');
    raw.emit('clock', 'không phải hàm');
    expect(await socket.emitWithAck('clock')).toBeGreaterThan(0);
  });

  it('gói tin thô dị dạng không làm server chết', async () => {
    const packets = [
      '40/play,"chuỗi"', '40/play,[1]', '40/play,null', '40/play,{"token":{"a":1}}', '40/la,', '40/__proto__,',
      '42/play,["disconnect"]', '42/play,["error","x"]', '42/play,[]', '42/play,{}', '42/play,["join"',
      '451-/play,["answer",{"_placeholder":true,"num":0}]', '99999', '4', '',
    ];
    for (const packet of packets) {
      // `headers` là phần mở rộng của Node, không có trong kiểu chuẩn của trình duyệt.
      const options = { headers: { origin: base } } as unknown as string[];
      const raw = new WebSocket(`${base.replace('http', 'ws')}/socket.io/?EIO=4&transport=websocket`, options);
      await new Promise((resolve, reject) => {
        raw.onopen = resolve;
        raw.onerror = reject;
      });
      raw.send('40/play,');
      raw.send(packet);
      await new Promise((resolve) => setTimeout(resolve, 20));
      raw.close();
    }
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    const host = await openHost();
    expect((await openPlayer(host.pin, 'An')).joined.ok).toBe(true);
  });

  it('làm sạch tên và từ chối tên rỗng', async () => {
    const host = await openHost();
    await openPlayer(host.pin, '  Lan ‮\u0000  Anh ');
    const state = await host.until((s) => s?.game.players.length === 1);
    expect(state?.game.players[0]?.name).toBe('Lan Anh');
    expect((await openPlayer(host.pin, ' ​ ')).joined.ok).toBe(false);
  });

  it('ngắt người gửi dồn dập', async () => {
    const { pin } = await openHost();
    const { socket } = await openPlayer(pin, 'A');
    const closed = new Promise((resolve) => socket.on('disconnect', resolve));
    for (let i = 0; i < 50; i++) socket.emit('clock', () => undefined);
    await closed;
  });
});

describe('chơi', () => {
  it('từ chối lệnh trễ từ phòng trước dù bước hiện tại trùng nhau', async () => {
    const host = await openHost();
    await host.command({ type: 'end' });
    await host.until((s) => s === null);
    await host.command({ type: 'create', quizId });
    const replacement = await host.until((s) => s !== null);
    expect(replacement?.roomId).not.toBe(host.roomId);
    for (const action of [{ type: 'end' }, { type: 'advance', step: 0 }] as const) {
      expect(await host.command(action)).toMatchObject({ ok: false, error: 'Phòng này không còn mở.' });
    }
    const other = open('/host', { extraHeaders: { origin: base, cookie } });
    expect(await track<HostState | null>(other)(() => true)).toMatchObject({
      roomId: replacement?.roomId, game: { phase: 'lobby', step: 0 },
    });
  });

  it('gửi lại join bằng cùng token giữ nguyên người chơi khi chưa nhận ACK', async () => {
    const host = await openHost();
    const request = { pin: host.pin, name: 'An', token: randomBytes(32).toString('hex') };
    const first: PlayerSocket = open('/play');
    first.emit('join', request, () => undefined);
    const previous = await host.until((s) => s?.game.players.length === 1);
    first.disconnect();
    const retry: PlayerSocket = open('/play');
    expect(await retry.timeout(3000).emitWithAck('join', request)).toEqual({ ok: true, token: request.token });
    const next = await host.until((s) => s?.game.players[0]?.connected === true);
    expect(next?.game.players).toEqual(previous?.game.players);
  });

  it('chơi hết trận và đóng phòng', async () => {
    const host = await openHost();
    const an = await openPlayer(host.pin, 'An');
    const binh = await openPlayer(host.pin, 'Bình');
    await host.until((s) => s?.game.players.length === 2);

    for (const [number, phaseAfter] of [[1, 'leaderboard'], [2, 'podium']] as const) {
      await host.next();
      await an.until((s) => s.phase === 'answering' && s.questionNumber === number);
      const ids = { questionId: String(number) };
      expect(await an.socket.emitWithAck('answer', { ...ids, optionId: 'a' })).toEqual({ ok: true });
      expect((await an.until((s) => s.answeredId === 'a')).result).toBeNull();
      expect(await binh.socket.emitWithAck('answer', { ...ids, optionId: 'b' })).toEqual({ ok: true });
      expect((await an.inPhase('reveal')).result?.correct).toBe(true);
      expect((await binh.inPhase('reveal')).result).toMatchObject({ correct: false, correctId: 'a', correctText: 'a' });
      await host.inPhase('reveal');
      await host.next();
      await host.inPhase(phaseAfter);
    }

    expect(await an.inPhase('podium')).toMatchObject({ rank: 1 });
    await host.next();
    expect(await an.inPhase('ended')).toMatchObject({ rank: 1 });
    await host.until((s) => s === null);
  });

  it('nhận cài đặt hợp lệ, từ chối giá trị lạ, và nhớ cho phòng sau', async () => {
    const host = await openHost();
    const settings = { ...DEFAULT_SETTINGS, timeLimit: 30, shuffleOptions: true } as const;
    expect(await host.command({ type: 'settings', settings })).toEqual({ ok: true });
    await host.until((s) => s?.game.settings.timeLimit === 30);
    for (const bad of [{ timeLimit: 7 }, { introSeconds: 0 }, { revealSeconds: 1e9 }]) {
      const command = { type: 'settings', settings: { ...settings, ...bad } } as const;
      expect(await host.command(command)).toMatchObject({ ok: false });
    }
    await host.command({ type: 'end' });
    await host.until((s) => s === null);
    await host.command({ type: 'create', quizId });
    expect((await host.until((s) => s !== null))?.game.settings).toEqual(settings);
  });

  it('host rời đi thì trận không tự chạy tiếp, quay lại thì chạy', async () => {
    const host = await openHost();
    const settings = { ...DEFAULT_SETTINGS, revealSeconds: 3 };
    await host.command({ type: 'settings', settings });
    const an = await openPlayer(host.pin, 'An');
    await host.until((s) => s?.game.players.length === 1);
    await host.next();
    await host.inPhase('intro');
    await host.next(); // Bỏ qua đếm ngược.
    await an.inPhase('answering');
    await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
    await an.inPhase('reveal');
    host.socket.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 3300));
    expect((await an.until(() => true)).phase).toBe('reveal');
    open('/host', { extraHeaders: { origin: base, cookie } });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await an.inPhase('leaderboard');
  }, 10_000);

  it('lưu kết quả sau mỗi câu, không phụ thuộc vào việc xóa bộ câu hỏi', async () => {
    const host = await openHost();
    const an = await openPlayer(host.pin, 'An');
    await openPlayer(host.pin, 'Bình');
    await host.until((s) => s?.game.players.length === 2);
    await host.next();
    await an.inPhase('answering');
    expect(listGames(db)).toEqual([]);
    await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
    await host.inPhase('answering');
    await host.next();
    await an.inPhase('reveal');

    const [summary] = listGames(db);
    expect(summary).toMatchObject({ title: 'Thử', playerCount: 2, endedAt: null });
    deleteQuiz(db, quizId);
    await host.command({ type: 'end' });
    await host.until((s) => s === null);
    const game = getGame(db, summary?.id ?? '');
    expect(game?.endedAt).not.toBeNull();
    expect(game?.questions.map((q) => q.id)).toEqual(['1']);
    expect(game?.players).toMatchObject([
      { name: 'An', rank: 1, answers: [{ questionIndex: 0, optionId: 'a', correct: true }] },
      { name: 'Bình', rank: 2, score: 0, answers: [{ optionId: null, correct: false }] },
    ]);
  });

  describe('khi không ghi được lịch sử', () => {
    const breakHistory = () =>
      db.$client.exec(`CREATE TRIGGER fail_answers BEFORE INSERT ON game_answers
        BEGIN SELECT RAISE(ABORT, 'ổ đĩa đầy'); END`);
    const fixHistory = () => db.$client.exec('DROP TRIGGER fail_answers');
    // Lỗi ghi được log ra; không để lẫn vào kết quả test.
    beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
    afterEach(() => vi.restoreAllMocks());

    it('giữ các câu chưa lưu, báo host, rồi lưu lại đúng thứ tự', async () => {
      const host = await openHost();
      const an = await openPlayer(host.pin, 'An');
      await host.until((s) => s?.game.players.length === 1);
      breakHistory();

      await host.next();
      await an.inPhase('answering');
      await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
      // Trận vẫn chạy tiếp, host được báo là còn một câu chưa lưu.
      await host.until((s) => s?.game.phase === 'reveal' && s.unsavedRounds === 1);
      expect(listGames(db)).toEqual([]);
      const { score } = await an.inPhase('reveal');

      await host.next();
      await host.inPhase('leaderboard');
      await host.next();
      await an.inPhase('answering');
      await an.socket.emitWithAck('answer', { questionId: '2', optionId: 'b' });
      await host.until((s) => s?.game.phase === 'reveal' && s.unsavedRounds === 2);

      fixHistory();
      await host.next();
      await host.until((s) => s?.game.phase !== 'reveal' && s?.unsavedRounds === 0);
      const [summary] = listGames(db);
      const game = getGame(db, summary?.id ?? '');
      expect(game?.players).toMatchObject([
        {
          name: 'An',
          score,
          answers: [
            { questionIndex: 0, optionId: 'a', correct: true },
            { questionIndex: 1, optionId: 'b', correct: false },
          ],
        },
      ]);
    });

    it('vẫn lỗi lúc kết thúc thì báo host lịch sử bị thiếu', async () => {
      const host = await openHost();
      const notice = new Promise<string>((resolve) => host.socket.on('notice', resolve));
      const an = await openPlayer(host.pin, 'An');
      await host.until((s) => s?.game.players.length === 1);
      breakHistory();
      await host.next();
      await an.inPhase('answering');
      await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
      await host.until((s) => s?.unsavedRounds === 1);
      await host.command({ type: 'end' });
      await host.until((s) => s === null);
      expect(await notice).toContain('thiếu 1 câu');
      fixHistory();
    });

    it('chặn xóa trong lúc retry và không tạo lại trận đã xóa sau khi ghi xong', async () => {
      const host = await openHost();
      const an = await openPlayer(host.pin, 'An');
      await host.until((s) => s?.game.players.length === 1);
      await host.next();
      await an.inPhase('answering');
      await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
      await host.inPhase('reveal');
      breakHistory();
      await host.next();
      await host.inPhase('leaderboard');
      await host.next();
      await an.until((view) => view.phase === 'answering' && view.questionNumber === 2);
      await an.socket.emitWithAck('answer', { questionId: '2', optionId: 'a' });
      await host.until((s) => s?.unsavedRounds === 1);
      await host.command({ type: 'end' });
      await host.until((s) => s === null);

      const remove = () => fetch(`${base}/api/host/games/${host.roomId}`, {
        method: 'DELETE', headers: { origin: base, cookie },
      });
      expect((await remove()).status).toBe(409);
      fixHistory();
      await expect.poll(() => listGames(db)[0]?.endedAt).toEqual(expect.any(Number));
      expect((await remove()).status).toBe(204);
      expect(getGame(db, host.roomId)).toBeUndefined();
    });

    it.each([true, false])('xử lý lỗi ghi thời điểm kết thúc (phục hồi = %s)', async (recovers) => {
      const host = await openHost();
      const notice = new Promise<string>((resolve) => host.socket.once('notice', resolve));
      const an = await openPlayer(host.pin, 'An');
      await host.until((s) => s?.game.players.length === 1);
      await host.next();
      await an.inPhase('answering');
      await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
      await host.inPhase('reveal');

      db.$client.exec(`CREATE TRIGGER fail_finish BEFORE UPDATE OF ended_at ON games
        BEGIN SELECT RAISE(ABORT, 'không cập nhật được'); END`);
      const closedAfter = Date.now();
      await host.command({ type: 'end' });
      await host.until((s) => s === null);
      expect(listGames(db)[0]?.endedAt).toBeNull();
      const closedBefore = Date.now();

      if (!recovers) {
        expect(await notice).toContain('chưa ghi được thời điểm kết thúc');
        expect(listGames(db)[0]).toMatchObject({ playedCount: 1, endedAt: null });
        return;
      }
      const draining = realtime.drainHistory();
      db.$client.exec('DROP TRIGGER fail_finish');
      await draining;
      const endedAt = listGames(db)[0]?.endedAt ?? 0;
      expect(endedAt).toBeGreaterThanOrEqual(closedAfter);
      expect(endedAt).toBeLessThanOrEqual(closedBefore);
    });

    it('tắt server khi không còn ai kết nối vẫn chờ ghi xong câu đang chờ', async () => {
      const host = await openHost();
      const an = await openPlayer(host.pin, 'An');
      await host.until((s) => s?.game.players.length === 1);
      breakHistory();
      await host.next();
      await an.inPhase('answering');
      await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
      await host.until((s) => s?.game.phase === 'reveal' && s.unsavedRounds === 1);

      // Không còn kết nối nào, nên HTTP server đóng xong ngay trong lúc câu đó còn chờ ghi lại.
      sockets.forEach((socket) => socket.disconnect());
      await expect.poll(() => realtime.engine.clientsCount).toBe(0);
      const draining = realtime.drainHistory();
      const httpClosed = new Promise((resolve) => server.close(resolve));
      await httpClosed;
      fixHistory();
      await draining;
      expect(listGames(db)[0]?.playedCount).toBe(1);
    });

    it('vẫn phát reveal và nhận lệnh khi kết nối SQLite khác đang giữ khóa ghi', async () => {
      await realtime.close();
      db.close();
      dataDir = mkdtempSync(join(tmpdir(), 'quiz-history-lock-'));
      db = openDb(dataDir);
      const lock = new Database(join(dataDir, 'quiz.sqlite'));
      try {
        await startGameServer();
        const host = await openHost();
        const an = await openPlayer(host.pin, 'An');
        await host.until((s) => s?.game.players.length === 1);
        await host.next();
        await an.inPhase('answering');

        lock.exec('BEGIN IMMEDIATE');
        expect(await an.socket.timeout(1500).emitWithAck('answer', {
          questionId: '1', optionId: 'a',
        })).toEqual({ ok: true });
        await host.until((s) => s?.game.phase === 'reveal' && s.unsavedRounds === 1);
        expect((await an.inPhase('reveal')).result?.correct).toBe(true);
        expect(await host.socket.timeout(1500).emitWithAck('clock')).toBeGreaterThan(0);
        lock.exec('ROLLBACK');

        // Không cần chuyển màn hình để kích hoạt retry.
        await host.until((s) => s?.game.phase === 'reveal' && s.unsavedRounds === 0);
        expect(listGames(db)[0]?.playedCount).toBe(1);
      } finally {
        lock.close();
      }
    });
  });

  it('không mở phòng với bộ câu hỏi còn thiếu hoặc không tồn tại', async () => {
    const socket: HostSocket = open('/host', { extraHeaders: { origin: base, cookie } });
    const broken = createQuiz(db, {
      ...quiz,
      questions: quiz.questions.map((q) => ({ ...q, correctId: '' })),
    });
    for (const [id, error] of [[broken.id, 'Còn 2 câu chưa xong'], ['lạ', 'Không tìm thấy']] as const) {
      expect(await socket.emitWithAck('command', { type: 'create', quizId: id })).toMatchObject({
        ok: false,
        error: expect.stringContaining(error),
      });
    }
  });

  it('vào lại bằng token thì giữ nguyên điểm', async () => {
    const host = await openHost();
    const an = await openPlayer(host.pin, 'An');
    await host.until((s) => s?.game.players.length === 1);
    await host.next();
    await an.inPhase('answering');
    await an.socket.emitWithAck('answer', { questionId: '1', optionId: 'a' });
    const { score } = await an.inPhase('reveal');
    expect(score).toBeGreaterThan(900);

    an.socket.disconnect();
    await host.until((s) => s?.game.players[0]?.connected === false);
    const again = track<PlayerView>(open('/play', { auth: { token: an.token } }));
    expect(await again((s) => s.phase === 'reveal')).toMatchObject({ name: 'An', score });
    await host.until((s) => s?.game.players[0]?.connected === true);
  });

  it('mở ở nơi khác thì kết nối cũ bị thay, người chơi vẫn có mặt', async () => {
    const host = await openHost();
    const an = await openPlayer(host.pin, 'An');
    const bye = new Promise((resolve) => an.socket.on('bye', resolve));
    const newer = track<PlayerView>(open('/play', { auth: { token: an.token } }));
    await newer((s) => s.name === 'An');
    expect(await bye).toBe('replaced');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await host.until(() => true))?.game.players[0]?.connected).toBe(true);
  });

  it('token lạ hoặc của người bị mời ra thì hết hiệu lực', async () => {
    const host = await openHost();
    const an = await openPlayer(host.pin, 'An');
    const state = await host.until((s) => s?.game.players.length === 1);
    const bye = new Promise((resolve) => an.socket.on('bye', resolve));
    await host.command({ type: 'kick', playerId: state?.game.players[0]?.id ?? '' });
    expect(await bye).toBe('kicked');
    for (const token of [an.token, 'bịa']) {
      const socket = open('/play', { auth: { token } });
      expect(await new Promise((resolve) => socket.on('bye', resolve))).toBe('expired');
    }
  });

  it('50 người cùng trả lời, mỗi đáp án được xác nhận nhanh', async () => {
    const host = await openHost();
    const all = await Promise.all(Array.from({ length: 50 }, (_, i) => openPlayer(host.pin, `Người ${i}`)));
    await host.until((s) => s?.game.players.length === 50);
    await host.next();
    await Promise.all(all.map((p) => p.inPhase('answering')));
    const times = await Promise.all(
      all.map(async ({ socket }, i) => {
        const start = performance.now();
        const ack: Ack = await socket.emitWithAck('answer', { questionId: '1', optionId: i % 2 ? 'a' : 'b' });
        expect(ack.ok).toBe(true);
        return performance.now() - start;
      }),
    );
    const state = await host.inPhase('reveal');
    expect(state?.game.reveal?.counts).toEqual({ a: 25, b: 25 });
    const p95 = times.sort((a, b) => a - b)[47] ?? Infinity;
    console.log(`p95: ${p95.toFixed(1)} ms`);
    expect(p95).toBeLessThan(250);
  });
});

// Giới hạn tổng miễn cho máy host, nên test về nó cần một địa chỉ không phải loopback. Các test
// khác đi qua localhost: kết nối mới tới IP LAN của chính máy đôi khi bị treo vài giây (đo được
// trên macOS), làm test chập chờn mà không liên quan tới app.
const lan = lanAddresses()[0];

describe('giới hạn kết nối', () => {
  const LIMITS = { total: 6, unjoined: 3, unjoinedMs: 1500, handshakeMs: 1000 };
  let limited: string;
  let limitedIo: ReturnType<typeof attachRealtime>;
  let stop: (() => Promise<void>) | undefined;

  /** Server riêng với giới hạn nhỏ, vào qua địa chỉ LAN để không được tính là máy host. */
  async function start(env: Record<string, string> = {}, limits = LIMITS): Promise<void> {
    const config = loadConfig(env);
    const limitedServer = serve({ fetch: createApp(config, db).fetch, port: 0, hostname: '0.0.0.0' }) as Server;
    const io = (limitedIo = attachRealtime(limitedServer, { config, db, limits }));
    if (!limitedServer.listening) await new Promise((resolve) => limitedServer.once('listening', resolve));
    const { port } = limitedServer.address() as AddressInfo;
    limited = `http://${lan ?? '127.0.0.1'}:${port}`;
    stop = () => io.close();
  }
  afterEach(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await stop?.();
    stop = undefined;
  });

  const connect = (namespace: string, headers: Record<string, string> = {}, url = limited) => {
    const socket = io(url + namespace, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      extraHeaders: { origin: url, ...headers },
    });
    sockets.push(socket);
    return socket;
  };
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Cùng server riêng nhưng vào qua localhost, nên được coi là máy host. */
  const localUrl = () => (lan ? limited.replace(lan, '127.0.0.1') : limited);

  /** Host mở phòng rồi cho `count` người chơi vào. */
  async function fill(count: number, hostUrl: string, playerUrl = limited) {
    const host: HostSocket = connect('/host', { cookie }, hostUrl);
    const until = track<HostState | null>(host);
    const room = until((state) => state !== null);
    expect(await host.timeout(3000).emitWithAck('command', { type: 'create', quizId })).toEqual({ ok: true });
    const state = await room;
    if (!state) throw new Error('Thiếu phòng');
    const { pin, roomId } = state;
    const players: (PlayerSocket & { token: string })[] = [];
    for (let i = 0; i < count; i++) {
      const socket: PlayerSocket = connect('/play', {}, playerUrl);
      expect(await outcome(socket)).toBe('connected');
      const ack = await socket.timeout(3000).emitWithAck('join', {
        pin, name: `Người ${i}`, token: randomBytes(32).toString('hex'),
      });
      if (!ack.ok) throw new Error(ack.error);
      players.push(Object.assign(socket, { token: ack.token }));
    }
    return { host, until, players, roomId };
  }

  it('ngắt kết nối nằm không vào phòng', async () => {
    await start();
    const idle = connect('/play', {}, localUrl());
    expect(await outcome(idle)).toBe('connected');
    const reason = new Promise((resolve) => idle.on('disconnect', resolve));
    expect(await Promise.race([reason, wait(LIMITS.unjoinedMs + 2000).then(() => 'vẫn còn kết nối')])).toBe(
      'io server disconnect',
    );
  });

  it('ngắt kết nối không vào namespace nào', async () => {
    await start();
    // Manager tự mở kết nối engine nhưng không có socket nào vào namespace.
    const manager = new Manager(localUrl(), {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { origin: localUrl() },
    });
    const closed = new Promise<void>((resolve) => manager.on('close', () => resolve()));
    await new Promise<void>((resolve) => manager.on('open', () => resolve()));
    expect(await Promise.race([closed.then(() => 'closed'), wait(3000).then(() => 'open')])).toBe('closed');
  });

  /**
   * Manager không tự đóng kết nối khi hết socket, giống một client cố tình giữ kết nối. Chỉ server
   * mới đóng được, và sự kiện 'close' cho biết lúc đó.
   */
  function stubborn(manager: Manager): Promise<'closed'> {
    Object.assign(manager, { _close: () => undefined });
    return new Promise((resolve) => manager.on('close', () => resolve('closed')));
  }
  const manager = () =>
    new Manager(localUrl(), { transports: ['websocket'], reconnection: false, extraHeaders: { origin: localUrl() } });

  it('không cho vào namespace mặc định để né hạn bắt tay', async () => {
    await start();
    const client = manager();
    const closed = stubborn(client);
    const root = client.socket('/');
    sockets.push(root);
    expect(await outcome(root)).toBe('not found');
    expect(await Promise.race([closed, wait(LIMITS.handshakeMs + 2000).then(() => 'vẫn mở')])).toBe('closed');
  });

  // Socket.IO tự đóng cả kết nối khi nhận lệnh vào lại namespace đang ở. Test giữ lại để biết
  // nếu bản nâng cấp sau bỏ hành vi đó: khi ấy một WebSocket có thể chiếm hết chỗ chưa vào phòng.
  it('mỗi kết nối chỉ được một socket người chơi', async () => {
    await start({}, { ...LIMITS, unjoinedMs: 60_000 });
    const client = manager();
    const first = client.socket('/play');
    sockets.push(first);
    expect(await outcome(first)).toBe('connected');
    const reason = new Promise((resolve) => first.once('disconnect', resolve));
    // socket.io-client luôn dùng lại socket cũ của cùng namespace. Quên nó đi để gửi thêm một lệnh
    // vào /play trên cùng kết nối, như một client tự viết.
    Reflect.set(client, 'nsps', {});
    sockets.push(client.socket('/play'));
    expect(await reason).toBe('transport close');
  });

  it('đóng kết nối mà client cố giữ sau khi bị mời ra', async () => {
    await start();
    const local = localUrl();
    const { host, players, roomId } = await fill(1, local, local);
    const [player] = players;
    if (!player) throw new Error('Thiếu người chơi');
    const closed = stubborn(player.io);
    const kicked = new Promise((resolve) => player.once('disconnect', resolve));
    const lobby = await track<HostState | null>(host)((s) => s?.game.players.length === 1);
    const playerId = lobby?.game.players[0]?.id ?? '';
    expect(await host.timeout(3000).emitWithAck('command', { type: 'kick', roomId, playerId })).toEqual({ ok: true });
    expect(await kicked).toBe('io server disconnect');
    expect(await Promise.race([closed, wait(LIMITS.handshakeMs + 2000).then(() => 'vẫn mở')])).toBe('closed');
  });

  it('vẫn trả chỗ khi đường truyền treo và bộ đệm ghi không thoát', async () => {
    await start();
    const local = localUrl();
    const { host, players, roomId } = await fill(1, local, local);
    const [player] = players;
    if (!player?.id) throw new Error('Thiếu người chơi');
    stubborn(player.io);
    const conn = limitedIo.of('/play').sockets.get(player.id)?.conn;
    if (!conn) throw new Error('Thiếu kết nối phía server');
    const kicked = new Promise((resolve) => player.once('disconnect', resolve));
    const lobby = await track<HostState | null>(host)((s) => s?.game.players.length === 1);
    const playerId = lobby?.game.players[0]?.id ?? '';
    expect(await host.timeout(3000).emitWithAck('command', { type: 'kick', roomId, playerId })).toEqual({ ok: true });
    expect(await kicked).toBe('io server disconnect');
    // Giả lập mạng treo: transport không ghi được nữa, nên gói mới nằm lại trong bộ đệm.
    conn.transport.writable = false;
    conn.write('kẹt');
    const engine = limitedIo.engine;
    expect(engine.clientsCount).toBe(2);
    for (let waited = 0; engine.clientsCount > 1 && waited < LIMITS.handshakeMs + 2000; waited += 50) await wait(50);
    expect(engine.clientsCount).toBe(1);
  });

  it('giới hạn số kết nối chưa vào phòng', async () => {
    // Hạn nằm không dài, để chỉ đo giới hạn số lượng mà không lẫn với việc ngắt vì nằm không.
    await start({}, { ...LIMITS, unjoinedMs: 60_000 });
    const all = Array.from({ length: 5 }, () => connect('/play', {}, localUrl()));
    // Kết nối dư được nhận rồi bị ngắt ngay. Chờ theo sự kiện để không phụ thuộc tốc độ máy.
    let dropped = 0;
    for (const socket of all) socket.once('disconnect', () => (dropped += 1));
    for (let waited = 0; dropped < 2 && waited < 5000; waited += 50) await wait(50);
    await wait(200);
    expect(dropped).toBe(2);
    expect(all.filter((socket) => socket.connected)).toHaveLength(3);
  });

  it.skipIf(!lan)('đủ tổng số kết nối thì từ chối máy lạ, máy host vẫn vào được', async () => {
    await start();
    // Máy host vào qua localhost, nên luôn được miễn giới hạn tổng.
    const local = localUrl();
    const { players } = await fill(5, local);
    // 1 host + 5 người chơi = 6, đã đủ.
    expect(await outcome(connect('/play'))).toBe('websocket error');
    expect(await outcome(connect('/host', { cookie }, local))).toBe('connected');
    // Người đã vào phòng không bị ngắt vì nằm không, kể cả khi đã quá hạn.
    await wait(LIMITS.unjoinedMs + 500);
    expect(players.every((socket) => socket.connected)).toBe(true);
  });

  it.skipIf(!lan)('với ALLOW_LAN_HOST, host ở máy khác vẫn vào được khi đã đủ', async () => {
    await start({ ALLOW_LAN_HOST: '1' });
    await fill(5, limited);
    expect(await outcome(connect('/play'))).toBe('websocket error');
    // Không có phiên host thì vẫn bị từ chối như mọi máy lạ.
    expect(await outcome(connect('/host'))).toBe('websocket error');
    expect(await outcome(connect('/host', { cookie }))).toBe('connected');
  });

  it('giới hạn mặc định chừa chỗ cho cả phòng vào lại khi kết nối cũ chưa đóng', () => {
    expect(CONNECTION_LIMITS.total).toBeGreaterThanOrEqual(1 + 2 * MAX_PLAYERS);
  });

  it.skipIf(!lan)('cả phòng vào lại được khi kết nối cũ chưa bị phát hiện là đã mất', async () => {
    // Đủ chỗ cho host, mỗi người một kết nối cũ và một kết nối mới, giống cách tính mặc định.
    await start({}, { ...LIMITS, total: 1 + 2 * 3 });
    const { host, until, players, roomId } = await fill(3, localUrl());
    const lobby = await until((s) => s?.game.players.length === players.length);
    if (!lobby) throw new Error('Thiếu phòng chờ');
    await host.timeout(3000).emitWithAck('command', { type: 'advance', roomId, step: lobby.game.step });
    const intro = await until((s) => s?.game.phase === 'intro');
    if (!intro) throw new Error('Thiếu màn hình giới thiệu');
    await host.timeout(3000).emitWithAck('command', { type: 'advance', roomId, step: intro.game.step });
    await until((s) => s?.game.phase === 'answering');
    expect(await players[0]?.timeout(3000).emitWithAck('answer', { questionId: '1', optionId: 'a' }))
      .toEqual({ ok: true });

    // Mở đủ WebSocket mới trước khi gửi token. Tất cả socket cũ vẫn còn tại đỉnh kết nối.
    const reconnecting = players.map(({ token }) => {
      const manager = new Manager(limited, {
        transports: ['websocket'],
        autoConnect: false,
        reconnection: false,
        timeout: 3000,
        extraHeaders: { origin: limited },
      });
      const again: PlayerSocket = manager.socket('/play', { auth: { token } });
      sockets.push(again);
      return { manager, again, state: track<PlayerView>(again) };
    });
    await Promise.all(reconnecting.map(({ manager }) => new Promise<void>((resolve, reject) => {
      manager.open((error) => error ? reject(error) : resolve());
    })));
    expect(players.every((socket) => socket.connected)).toBe(true);
    const replaced = players.map((old) => new Promise((resolve) => old.once('bye', resolve)));
    const snapshots = await Promise.all(reconnecting.map(async ({ again, state }) => {
      again.connect();
      return state((view) => view.phase === 'answering');
    }));
    expect(snapshots.map((view) => view.answeredId)).toEqual(['a', null, null]);
    const answers = await Promise.all(reconnecting.slice(1).map(({ again }) =>
      again.timeout(3000).emitWithAck('answer', { questionId: '1', optionId: 'a' }),
    ));
    expect(answers).toEqual([{ ok: true }, { ok: true }]);
    await until((s) => s?.game.phase === 'reveal');
    expect(await Promise.all(replaced)).toEqual(['replaced', 'replaced', 'replaced']);
  });

  it('đóng phòng thì trả chỗ ngay, ván sau vào được liền', async () => {
    await start({}, { ...LIMITS, unjoined: 3, unjoinedMs: 60_000 });
    const local = localUrl();
    const { players, roomId } = await fill(3, local, local);
    // Người chơi nhận kết quả cuối trước, rồi mới bị ngắt.
    const finished = players.map(
      (socket) =>
        new Promise<string[]>((resolve) => {
          const seen: string[] = [];
          socket.on('state', (view) => seen.push(view.phase));
          socket.once('disconnect', (reason) => resolve([...seen.slice(-1), reason]));
        }),
    );
    const host: HostSocket = connect('/host', { cookie }, local);
    await outcome(host);
    expect(await host.timeout(3000).emitWithAck('command', { type: 'end', roomId })).toEqual({ ok: true });
    for (const result of await Promise.all(finished)) expect(result).toEqual(['ended', 'io server disconnect']);

    // Trước đây kết nối ván cũ chiếm hết 3 chỗ chưa vào phòng thêm 30 giây.
    const next = connect('/play', {}, local);
    expect(await outcome(next)).toBe('connected');
    await wait(300);
    expect(next.connected).toBe(true);
  });
});
