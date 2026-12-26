import type { Server as HttpServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type DefaultEventsMap, type Namespace, type Socket } from 'socket.io';
import {
  MAX_PLAYERS,
  type Ack,
  type GameSettings,
  type HostClientEvents,
  type HostServerEvents,
  type PlayerClientEvents,
  type PlayerServerEvents,
} from '../../shared/game.ts';
import type { Config } from '../config.ts';
import { quizProblem } from '../../shared/quiz.ts';
import { finishGame, saveRound } from '../db/history.ts';
import type { Db } from '../db/index.ts';
import { getQuiz } from '../db/quizzes.ts';
import { GameError } from '../game/game.ts';
import { hasHostSession } from '../http/auth.ts';
import { clientAddress, isKnownHost, isLocalRequest, isSameOrigin } from '../http/guards.ts';
import { joinUrls } from '../http/network.ts';
import { RateLimiter } from '../http/rate-limit.ts';
import { missingImage } from '../media.ts';
import { answerMessage, hostCommand, joinMessage } from './messages.ts';
import { monotonicNow, Room } from './room.ts';

type PlayerData = { playerId?: string; idleTimer?: NodeJS.Timeout };
type PlayerSocket = Socket<PlayerClientEvents, PlayerServerEvents, DefaultEventsMap, PlayerData>;

const HOST_UPDATE_MS = 100;
const MAX_EVENTS_PER_SECOND = 20;
const HISTORY_RETRY_MS = 500;
const HISTORY_CLOSE_RETRIES = 3;

type ClosingHistory = { endedAt: Date; retries: number };

/** Giới hạn để một máy trong Wi-Fi không mở hàng nghìn kết nối làm cạn bộ nhớ. */
export const CONNECTION_LIMITS = {
  /**
   * Tổng kết nối. Khi cả phòng rớt Wi-Fi cùng lúc, server cần tới 10 giây (ping) mới biết kết
   * nối cũ đã chết, nên chừa đủ cho mỗi người một kết nối cũ và một kết nối mới, cộng thêm chỗ
   * cho host và người mới vào. Giới hạn kiểm tra trước khi đọc token, nên không ưu tiên được.
   */
  total: 2 * MAX_PLAYERS + 100,
  /**
   * Kết nối chưa vào phòng. Điện thoại chỉ mở kết nối khi bấm "Vào chơi", nhưng cả phòng có
   * thể bấm cùng lúc, nên vẫn chừa đủ cho mọi người.
   */
  unjoined: MAX_PLAYERS,
  /** Ngắt kết nối không vào phòng trong khoảng này. */
  unjoinedMs: 30_000,
  /** Kết nối chưa vào namespace nào (mặc định Socket.IO giữ tới 45 giây). App vào ngay khi nối. */
  handshakeMs: 10_000,
};

type Options = {
  config: Config;
  db: Db;
  /** Cài đặt ban đầu của phòng đầu tiên; phần thiếu lấy theo mặc định. */
  settings?: Partial<GameSettings>;
  /** Giới hạn số lần nhập sai PIN mỗi phút cho mỗi địa chỉ. */
  pinAttempts?: number;
  limits?: typeof CONNECTION_LIMITS;
};

export function attachRealtime(
  http: HttpServer,
  {
    config,
    db,
    settings = {},
    // Trong Docker, cả phòng có thể chung một địa chỉ NAT, nên vài người gõ nhầm không được
    // khóa tất cả. 60 lần mỗi phút vẫn cần nhiều ngày để dò hết một triệu mã.
    pinAttempts = config.adminPort === null ? 10 : 60,
    limits = CONNECTION_LIMITS,
  }: Options,
) {
  let stopping = false;
  const io = new Server(http, {
    serveClient: false,
    // Chỉ dùng WebSocket: trình duyệt luôn gửi Origin khi bắt tay, nên kiểm tra được nguồn.
    transports: ['websocket'],
    maxHttpBufferSize: 4096,
    // Phát hiện điện thoại mất mạng trong khoảng 10 giây.
    pingInterval: 5000,
    pingTimeout: 5000,
    connectTimeout: limits.handshakeMs,
    allowRequest: (req, done) => {
      const { host, origin, cookie } = req.headers;
      if (stopping || !isKnownHost(host, config) || !isSameOrigin(origin, host)) return done(null, false);
      // Host luôn vào được, để không ai khóa được chủ phòng khỏi phòng của mình. Với
      // ALLOW_LAN_HOST, host có thể ở máy khác nên nhận ra bằng phiên đăng nhập.
      const fromHost = () =>
        isLocalRequest(host, clientAddress(req.socket, config)) ||
        (config.allowLanHost && hasHostSession(db, cookie));
      done(null, io.engine.clientsCount < limits.total || fromHost());
    },
  });
  // Namespace mặc định luôn tồn tại mà app không dùng. Vào được đó thì kết nối thoát khỏi hạn
  // `handshakeMs` mà không bị giới hạn nào khác, nên từ chối.
  io.of('/').use((_socket, next) => next(new Error('not found')));
  const hosts: Namespace<HostClientEvents, HostServerEvents> = io.of('/host');
  const players: Namespace<PlayerClientEvents, PlayerServerEvents, DefaultEventsMap, PlayerData> =
    io.of('/play');

  const wrongPins = new RateLimiter(pinAttempts, 60_000);
  /** Mỗi người chơi chỉ có một kết nối đang hoạt động. */
  const socketOf = new Map<string, PlayerSocket>();
  /** Kết nối người chơi chưa gắn với ai trong phòng. */
  const unjoined = new Set<PlayerSocket>();
  let room: Room | null = null;
  /** Nhớ cho phòng sau, tới khi server tắt. Không ghi vào database. */
  let lastSettings = settings;

  // --- Gửi trạng thái ---

  let hostTimer: NodeJS.Timeout | undefined;
  const historyTimers = new Map<Room, NodeJS.Timeout>();
  function clearHistoryTimers(): void {
    for (const timer of historyTimers.values()) clearTimeout(timer);
    historyTimers.clear();
  }
  http.once('close', () => {
    clearTimeout(hostTimer);
    room?.close();
    // Khi đang tắt, drainHistory() giữ hàng chờ tới khi ghi xong hoặc hết hạn, rồi tự dọn.
    // HTTP server có thể đóng xong trước đó, ví dụ khi không còn ai kết nối.
    if (!stopping) clearHistoryTimers();
  });

  function hostState() {
    return (
      room && {
        roomId: room.id,
        pin: room.pin,
        joinUrls: joinUrls(config),
        game: room.game.hostView(),
        unsavedRounds: room.unsavedRounds,
      }
    );
  }

  function sendHost(): void {
    clearTimeout(hostTimer);
    hostTimer = undefined;
    const state = hostState();
    for (const socket of hosts.sockets.values()) {
      // Tab khác có thể vừa đăng xuất, hoặc phiên đã hết hạn.
      if (hasHostSession(db, socket.handshake.headers.cookie)) socket.emit('state', state);
      else socket.disconnect();
    }
  }

  /** Gộp các thay đổi dồn dập (nhiều người cùng vào hoặc cùng trả lời). */
  function sendHostSoon(): void {
    hostTimer ??= setTimeout(sendHost, HOST_UPDATE_MS);
  }

  function notifyHosts(message: string): void {
    for (const socket of hosts.sockets.values()) {
      if (hasHostSession(db, socket.handshake.headers.cookie)) socket.emit('notice', message);
    }
  }

  function scheduleHistory(current: Room, delay: number, closing?: ClosingHistory): void {
    const timer = setTimeout(() => {
      historyTimers.delete(current);
      flushHistory(current, closing);
      if (!stopping && room === current) sendHostSoon();
    }, delay);
    timer.unref();
    historyTimers.set(current, timer);
  }

  /** Mỗi lượt chỉ ghi một câu, để timer và socket vẫn chạy giữa các lượt lưu. */
  function flushHistory(current: Room, closing?: ClosingHistory): void {
    if (historyTimers.has(current)) return;
    const { id, game } = current;
    const record = { id, title: game.title, questions: game.questions, startedAt: current.startedAt ?? new Date() };
    try {
      current.saveNextRound((round) => saveRound(db, record, round));
      if (current.unsavedRounds > 0) scheduleHistory(current, 0, closing);
      else if (closing && current.hasSavedRounds) finishGame(db, id, closing.endedAt);
    } catch (error) {
      console.error(`Không lưu được kết quả trận ${id}:`, error);
      if (!closing) {
        scheduleHistory(current, HISTORY_RETRY_MS);
      } else if (closing.retries > 0) {
        scheduleHistory(current, HISTORY_RETRY_MS, { ...closing, retries: closing.retries - 1 });
      } else {
        const detail = current.unsavedRounds > 0
          ? `thiếu ${current.unsavedRounds} câu`
          : 'chưa ghi được thời điểm kết thúc';
        notifyHosts(`Lịch sử trận vừa xong ${detail} vì không ghi được vào database. Xem log của server để biết lý do.`);
      }
    }
  }

  /** Gọi sau mỗi lần đổi màn hình. */
  function sendAll(): void {
    const current = room;
    if (current) {
      if (current.game.phase === 'intro') current.startedAt ??= new Date();
      current.queueRound();
      if (current.game.phase !== 'ended') flushHistory(current);
    }
    sendHost();
    if (!current) return;
    for (const [id, view] of current.game.playerViews()) socketOf.get(id)?.emit('state', view);
  }

  /** Chạy một thay đổi lên trận đấu rồi gửi cho đúng những người cần biết. */
  function change(current: Room, action: () => void, playerId?: string): void {
    const before = current.game.step;
    try {
      action();
    } finally {
      // Kể cả khi action báo lỗi, tick() bên trong có thể đã đổi giai đoạn.
      current.schedule();
      if (current.game.step !== before) {
        sendAll();
      } else {
        sendHostSoon();
        const view = playerId && current.game.playerView(playerId);
        if (view) socketOf.get(playerId)?.emit('state', view);
      }
      if (current.game.phase === 'ended') closeRoom(current);
    }
  }

  function openRoom(quizId: string): void {
    if (room) return;
    const quiz = getQuiz(db, quizId);
    if (!quiz) throw new GameError('Không tìm thấy bộ câu hỏi này.');
    const problem = quizProblem(quiz);
    if (problem) throw new GameError(problem);
    const missing = missingImage(config.dataDir, quiz.questions);
    if (missing !== undefined) throw new GameError(`Ảnh ở câu ${missing} không còn. Hãy chọn lại hoặc bỏ ảnh.`);
    const next: Room = new Room(quiz, {
      settings: lastSettings,
      onTimer: () => {
        next.schedule();
        sendAll();
      },
    });
    room = next;
    sendHost();
  }

  function closeRoom(current: Room): void {
    current.close();
    if (room !== current) return;
    room = null;
    // Kết quả cuối đã gửi xong; trả chỗ ngay cho ván sau thay vì giữ kết nối thêm 30 giây.
    // Điện thoại chỉ nối lại khi người chơi vào phòng mới.
    for (const socket of socketOf.values()) {
      delete socket.data.playerId;
      release(socket);
    }
    socketOf.clear();
    const closing = { endedAt: new Date(), retries: HISTORY_CLOSE_RETRIES };
    const pending = historyTimers.get(current);
    if (pending) {
      clearTimeout(pending);
      scheduleHistory(current, HISTORY_RETRY_MS, closing);
    } else {
      flushHistory(current, closing);
    }
    sendHost();
  }

  // --- Host ---

  hosts.use((socket, next) => {
    const { headers } = socket.handshake;
    const address = clientAddress(socket.request.socket, config);
    const allowed =
      !stopping && (config.allowLanHost || isLocalRequest(headers.host, address)) &&
      hasHostSession(db, headers.cookie);
    next(allowed ? undefined : new Error('unauthorized'));
  });

  function setHostConnected(connected: boolean): void {
    const current = room;
    if (current && !stopping) change(current, () => current.game.setHostConnected(connected));
  }

  hosts.on('connection', (socket) => {
    setHostConnected(true);
    socket.emit('state', hostState());
    socket.on('disconnect', () => {
      if (hosts.sockets.size === 0) setHostConnected(false);
    });
    socket.on('clock', (ack) => reply(ack, monotonicNow()));
    socket.on('command', (raw, ack) =>
      respond(ack, () => {
        if (stopping) throw new GameError('Server đang tắt.');
        // Kiểm tra lại mỗi lệnh để việc đăng xuất có hiệu lực ngay.
        if (!hasHostSession(db, socket.handshake.headers.cookie)) {
          socket.disconnect();
          throw new GameError('Bạn cần đăng nhập lại.');
        }
        const command = parse(hostCommand, raw, 'Lệnh không hợp lệ.');
        if (command.type === 'create') return openRoom(command.quizId);
        const current = room;
        if (!current || command.roomId !== current.id) throw new GameError('Phòng này không còn mở.');
        change(current, () => {
          switch (command.type) {
            case 'advance':
              return current.game.advance(command.step);
            case 'settings':
              current.game.setSettings(command.settings);
              lastSettings = command.settings;
              return;
            case 'pause':
              return current.game.setPaused(command.step, command.paused);
            case 'lock':
              return current.game.setLocked(command.locked);
            case 'end':
              return current.game.end();
            case 'kick': {
              current.kick(command.playerId);
              const kicked = socketOf.get(command.playerId);
              socketOf.delete(command.playerId);
              kicked?.emit('bye', 'kicked');
              if (kicked) release(kicked);
            }
          }
        });
        // Gửi trước phản hồi, để host luôn thấy kết quả của lệnh mình vừa bấm.
        if (hostTimer) sendHost();
      }),
    );
  });

  // --- Người chơi ---

  /**
   * Ngắt khỏi namespace nhưng để client tự đóng kết nối, để nó biết là do server và không tự nối
   * lại. Client lạ vẫn giữ kết nối trơ (không còn namespace nào, không còn hạn bắt tay) thì đóng hẳn.
   */
  function release(socket: PlayerSocket): void {
    const { conn } = socket;
    socket.disconnect();
    setTimeout(() => {
      if (conn.readyState !== 'open') return;
      const inUse = [...hosts.sockets.values(), ...players.sockets.values()].some((s) => s.conn === conn);
      // Đã chờ đủ lâu cho "bye" và kết quả cuối. Bỏ phần còn trong bộ đệm: với đường truyền treo,
      // close() thường sẽ chờ bộ đệm thoát mãi mà không trả chỗ.
      if (!inUse) conn.close(true);
    }, limits.handshakeMs).unref();
  }

  /** Kết nối chưa vào phòng chỉ được giữ một lúc. */
  function watchIdle(socket: PlayerSocket): void {
    unjoined.add(socket);
    clearTimeout(socket.data.idleTimer);
    socket.data.idleTimer = setTimeout(() => {
      if (!socket.data.playerId) socket.disconnect(true);
    }, limits.unjoinedMs);
  }

  function bind(socket: PlayerSocket, current: Room, playerId: string): void {
    unjoined.delete(socket);
    clearTimeout(socket.data.idleTimer);
    const old = socketOf.get(playerId);
    socketOf.set(playerId, socket);
    socket.data.playerId = playerId;
    if (old && old !== socket) {
      old.emit('bye', 'replaced');
      release(old);
    }
    change(current, () => current.game.setConnected(playerId, true), playerId);
  }

  players.on('connection', (socket) => {
    if (stopping) {
      socket.disconnect(true);
      return;
    }
    limitEvents(socket);
    const token: unknown = socket.handshake.auth['token'];
    if (typeof token === 'string') {
      const playerId = room?.playerIdFor(token);
      if (room && playerId) bind(socket, room, playerId);
      else socket.emit('bye', 'expired');
    }
    if (!socket.data.playerId) {
      if (unjoined.size >= limits.unjoined) {
        socket.disconnect(true);
        return;
      }
      watchIdle(socket);
    }

    socket.on('clock', (ack) => reply(ack, monotonicNow()));

    socket.on('join', (raw, ack) =>
      respond(ack, () => {
        if (stopping) throw new GameError('Server đang tắt.');
        const { pin, name, token } = parse(joinMessage, raw, 'Hãy kiểm tra lại mã PIN và tên.');
        const current = room;
        const existing = current?.pin === pin ? current.playerIdFor(token) : undefined;
        if (current && existing && (!socket.data.playerId || socket.data.playerId === existing)) {
          bind(socket, current, existing);
          return { token };
        }
        if (socket.data.playerId) throw new GameError('Bạn đã ở trong phòng.');
        const wait = wrongPins.blockedFor(socket.handshake.address);
        if (wait > 0) throw new GameError(`Nhập sai quá nhiều lần. Hãy đợi ${wait} giây.`);
        if (!current || current.pin !== pin) {
          wrongPins.hit(socket.handshake.address);
          throw new GameError('Không tìm thấy phòng với mã PIN này.');
        }
        bind(socket, current, current.join(name, token));
        return { token };
      }),
    );

    socket.on('answer', (raw, ack) =>
      respond(ack, () => {
        if (stopping) throw new GameError('Server đang tắt.');
        const { playerId } = socket.data;
        const current = room;
        if (!current || !playerId) throw new GameError('Bạn không còn trong phòng.');
        const { questionId, optionId } = parse(answerMessage, raw, 'Đáp án không hợp lệ.');
        change(current, () => current.game.answer(playerId, questionId, optionId), playerId);
      }),
    );

    socket.on('disconnect', () => {
      unjoined.delete(socket);
      clearTimeout(socket.data.idleTimer);
      const { playerId } = socket.data;
      // Nếu đã có kết nối mới thay thế thì người chơi vẫn đang có mặt.
      if (!room || !playerId || socketOf.get(playerId) !== socket) return;
      const current = room;
      socketOf.delete(playerId);
      if (!stopping) change(current, () => current.game.setConnected(playerId, false));
    });
  });

  function isGameInUse(id: string): boolean {
    return room?.id === id || [...historyTimers.keys()].some((current) => current.id === id);
  }

  async function drainHistory(timeoutMs = 2500): Promise<void> {
    stopping = true;
    if (room) {
      room.close();
      room.queueRound();
      flushHistory(room);
    }
    const deadline = performance.now() + timeoutMs;
    while (historyTimers.size && performance.now() < deadline) await delay(25);
    for (const current of historyTimers.keys()) {
      console.error(`Server tắt khi chưa lưu xong lịch sử trận ${current.id} (còn ${current.unsavedRounds} câu).`);
    }
    clearHistoryTimers();
  }

  return Object.assign(io, { isGameInUse, drainHistory, canCleanImages: () => !room && !historyTimers.size && !stopping });
}

/** Ngắt kết nối nào gửi dồn dập bất thường. */
function limitEvents(socket: PlayerSocket): void {
  let windowStart = 0;
  let count = 0;
  socket.use((_event, next) => {
    const now = Date.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      count = 0;
    }
    count += 1;
    if (count > MAX_EVENTS_PER_SECOND) socket.disconnect(true);
    else next();
  });
}

function parse<T>(
  schema: { safeParse: (raw: unknown) => { success: true; data: T } | { success: false } },
  raw: unknown,
  error: string,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new GameError(error);
  return result.data;
}

/** Client không đáng tin có thể không gửi kèm callback. */
function reply<T>(ack: unknown, value: T): void {
  if (typeof ack === 'function') (ack as (value: T) => void)(value);
}

/** `action` có thể trả về dữ liệu gửi kèm phản hồi. */
function respond(ack: unknown, action: () => unknown): void {
  try {
    reply<Ack>(ack, { ok: true, ...(action() as object | undefined) });
  } catch (error) {
    if (!(error instanceof GameError)) console.error(error);
    const message = error instanceof GameError ? error.message : 'Server gặp lỗi. Hãy thử lại.';
    reply<Ack>(ack, { ok: false, error: message });
  }
}
