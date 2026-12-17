import type { Server as HttpServer } from 'node:http';
import { Server, type DefaultEventsMap, type Namespace, type Socket } from 'socket.io';
import type {
  Ack,
  GameSettings,
  HostClientEvents,
  HostServerEvents,
  PlayerClientEvents,
  PlayerServerEvents,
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
import { answerMessage, hostCommand, joinMessage } from './messages.ts';
import { monotonicNow, Room } from './room.ts';

type PlayerData = { playerId?: string };
type PlayerSocket = Socket<PlayerClientEvents, PlayerServerEvents, DefaultEventsMap, PlayerData>;

const HOST_UPDATE_MS = 100;
const MAX_EVENTS_PER_SECOND = 20;

type Options = {
  config: Config;
  db: Db;
  /** Cài đặt ban đầu của phòng đầu tiên; phần thiếu lấy theo mặc định. */
  settings?: Partial<GameSettings>;
  /** Giới hạn số lần nhập sai PIN mỗi phút cho mỗi địa chỉ. */
  pinAttempts?: number;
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
  }: Options,
) {
  const io = new Server(http, {
    serveClient: false,
    // Chỉ dùng WebSocket: trình duyệt luôn gửi Origin khi bắt tay, nên kiểm tra được nguồn.
    transports: ['websocket'],
    maxHttpBufferSize: 4096,
    // Phát hiện điện thoại mất mạng trong khoảng 10 giây.
    pingInterval: 5000,
    pingTimeout: 5000,
    allowRequest: (req, done) => {
      const { host, origin } = req.headers;
      done(null, isKnownHost(host, config) && isSameOrigin(origin, host));
    },
  });
  const hosts: Namespace<HostClientEvents, HostServerEvents> = io.of('/host');
  const players: Namespace<PlayerClientEvents, PlayerServerEvents, DefaultEventsMap, PlayerData> =
    io.of('/play');

  const wrongPins = new RateLimiter(pinAttempts, 60_000);
  /** Mỗi người chơi chỉ có một kết nối đang hoạt động. */
  const socketOf = new Map<string, PlayerSocket>();
  let room: Room | null = null;
  /** Nhớ cho phòng sau, tới khi server tắt. Không ghi vào database. */
  let lastSettings = settings;

  // --- Gửi trạng thái ---

  let hostTimer: NodeJS.Timeout | undefined;

  function hostState() {
    return (
      room && {
        pin: room.pin,
        joinUrls: joinUrls(config),
        game: room.game.hostView(),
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

  /** Lỗi ghi database không được làm dừng trận đang chơi. */
  function save(current: Room, write: () => void): void {
    try {
      write();
    } catch (error) {
      console.error(`Không lưu được kết quả trận ${current.id}:`, error);
    }
  }

  /** Gọi sau mỗi lần đổi màn hình. */
  function sendAll(): void {
    sendHost();
    if (!room) return;
    const current = room;
    if (current.game.phase === 'intro') current.startedAt ??= new Date();
    const round = current.takeRound();
    if (round) {
      const { id, startedAt, game } = current;
      save(current, () =>
        saveRound(
          db,
          { id, title: game.title, questions: game.questions, startedAt: startedAt ?? new Date() },
          round,
        ),
      );
    }
    for (const [id, view] of room.game.playerViews()) socketOf.get(id)?.emit('state', view);
  }

  /** Chạy một thay đổi lên trận đấu rồi gửi cho đúng những người cần biết. */
  function change(current: Room, action: () => void, playerId?: string): void {
    const before = current.game.hostView().step;
    try {
      action();
    } finally {
      // Kể cả khi action báo lỗi, tick() bên trong có thể đã đổi giai đoạn.
      current.schedule();
      if (current.game.hostView().step !== before) {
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
    if (current.hasSavedRounds) save(current, () => finishGame(db, current.id));
    if (room !== current) return;
    room = null;
    for (const socket of socketOf.values()) delete socket.data.playerId;
    socketOf.clear();
    sendHost();
  }

  // --- Host ---

  hosts.use((socket, next) => {
    const { headers } = socket.handshake;
    const address = clientAddress(socket.request.socket, config);
    const allowed =
      (config.allowLanHost || isLocalRequest(headers.host, address)) &&
      hasHostSession(db, headers.cookie);
    next(allowed ? undefined : new Error('unauthorized'));
  });

  function setHostConnected(connected: boolean): void {
    const current = room;
    if (current) change(current, () => current.game.setHostConnected(connected));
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
        // Kiểm tra lại mỗi lệnh để việc đăng xuất có hiệu lực ngay.
        if (!hasHostSession(db, socket.handshake.headers.cookie)) {
          socket.disconnect();
          throw new GameError('Bạn cần đăng nhập lại.');
        }
        const command = parse(hostCommand, raw, 'Lệnh không hợp lệ.');
        if (command.type === 'create') return openRoom(command.quizId);
        const current = room;
        if (!current) throw new GameError('Chưa có phòng nào mở.');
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
              kicked?.disconnect();
            }
          }
        });
        // Gửi trước phản hồi, để host luôn thấy kết quả của lệnh mình vừa bấm.
        if (hostTimer) sendHost();
      }),
    );
  });

  // --- Người chơi ---

  function bind(socket: PlayerSocket, current: Room, playerId: string): void {
    const old = socketOf.get(playerId);
    socketOf.set(playerId, socket);
    socket.data.playerId = playerId;
    if (old && old !== socket) {
      old.emit('bye', 'replaced');
      old.disconnect();
    }
    change(current, () => current.game.setConnected(playerId, true), playerId);
  }

  players.on('connection', (socket) => {
    limitEvents(socket);
    const token: unknown = socket.handshake.auth['token'];
    if (typeof token === 'string') {
      const playerId = room?.playerIdFor(token);
      if (room && playerId) bind(socket, room, playerId);
      else socket.emit('bye', 'expired');
    }

    socket.on('clock', (ack) => reply(ack, monotonicNow()));

    socket.on('join', (raw, ack) =>
      respond(ack, () => {
        if (socket.data.playerId) throw new GameError('Bạn đã ở trong phòng.');
        const wait = wrongPins.blockedFor(socket.handshake.address);
        if (wait > 0) throw new GameError(`Nhập sai quá nhiều lần. Hãy đợi ${wait} giây.`);
        const { pin, name } = parse(joinMessage, raw, 'Hãy kiểm tra lại mã PIN và tên.');
        if (!room || room.pin !== pin) {
          wrongPins.hit(socket.handshake.address);
          throw new GameError('Không tìm thấy phòng với mã PIN này.');
        }
        const { playerId, token: newToken } = room.join(name);
        bind(socket, room, playerId);
        return { token: newToken };
      }),
    );

    socket.on('answer', (raw, ack) =>
      respond(ack, () => {
        const { playerId } = socket.data;
        const current = room;
        if (!current || !playerId) throw new GameError('Bạn không còn trong phòng.');
        const { questionId, optionId } = parse(answerMessage, raw, 'Đáp án không hợp lệ.');
        change(current, () => current.game.answer(playerId, questionId, optionId), playerId);
      }),
    );

    socket.on('disconnect', () => {
      const { playerId } = socket.data;
      // Nếu đã có kết nối mới thay thế thì người chơi vẫn đang có mặt.
      if (!room || !playerId || socketOf.get(playerId) !== socket) return;
      const current = room;
      socketOf.delete(playerId);
      change(current, () => current.game.setConnected(playerId, false));
    });
  });

  return io;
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
