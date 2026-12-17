import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { io, type ManagerOptions, type Socket, type SocketOptions } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { getGame, listGames } from '../../src/server/db/history.ts';
import { openDb, type Db } from '../../src/server/db/index.ts';
import { createQuiz, deleteQuiz } from '../../src/server/db/quizzes.ts';
import { attachRealtime } from '../../src/server/realtime/index.ts';
import {
  DEFAULT_SETTINGS,
  type Ack,
  type HostClientEvents,
  type HostServerEvents,
  type HostState,
  type PlayerClientEvents,
  type PlayerServerEvents,
  type PlayerView,
  type Quiz,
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

beforeEach(async () => {
  sockets = [];
  db = openDb(null);
  quizId = createQuiz(db, quiz).id;
  const config = loadConfig({});
  server = serve({ fetch: createApp(config, db).fetch, port: 0, hostname: '127.0.0.1' }) as Server;
  realtime = attachRealtime(server, { config, db, pinAttempts: 3, settings: { introSeconds: 0.02, autoAdvance: false } });
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const res = await fetch(`${base}/api/host/setup`, {
    method: 'POST',
    headers: { origin: base },
    body: JSON.stringify({ password: 'mật khẩu rất dài' }),
  });
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
});

afterEach(async () => {
  sockets.forEach((s) => s.disconnect());
  await realtime.close();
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
  const command = (c: Parameters<HostClientEvents['command']>[0]) => socket.emitWithAck('command', c);
  expect(await command({ type: 'create', quizId })).toEqual({ ok: true });
  const state = await until((s) => s !== null);
  if (!state) throw new Error('Thiếu phòng');
  const next = async () => {
    const current = await until((s) => s !== null);
    return command({ type: 'advance', step: current?.game.step ?? -1 });
  };
  const inPhase = (phase: string) => until((s) => s?.game.phase === phase);
  return { socket, until, command, next, inPhase, pin: state.pin };
}

async function openPlayer(pin: string, name: string) {
  const socket: PlayerSocket = open('/play');
  const until = track<PlayerView>(socket);
  const joined = await socket.emitWithAck('join', { pin, name });
  const inPhase = (phase: string) => until((s) => s.phase === phase);
  return { socket, until, inPhase, joined, token: joined.ok ? joined.token : '' };
}

const outcome = (socket: Socket) =>
  new Promise<string>((resolve) => {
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
      expect((await binh.inPhase('reveal')).result).toMatchObject({ correct: false, correctText: 'a' });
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
