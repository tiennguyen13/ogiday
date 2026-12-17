import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  ByeReason,
  PlayerClientEvents,
  PlayerServerEvents,
  PlayerView,
} from '../../shared/game.ts';
import { seedClock, syncClock } from '../ui/clock.ts';

const TOKEN_KEY = 'ogiday.token';
const PROBE_MS = 2000;

const BYE_MESSAGE: Record<Exclude<ByeReason, 'replaced'>, string> = {
  expired: 'Phòng trước đã đóng. Nhập mã PIN để vào phòng mới.',
  kicked: 'Chủ phòng đã mời bạn ra.',
};

type Answer = { questionId: string; optionId: string };

/** Kết nối của người chơi: vào phòng, tự vào lại khi rớt mạng, và gửi đáp án. */
export class PlayerSession {
  view = $state.raw<PlayerView | null>(null);
  online = $state(true);
  /** Đang thử vào lại phòng cũ khi vừa mở trang. */
  resuming = $state(false);
  /** Người chơi đã mở phòng ở tab hoặc máy khác. */
  replaced = $state(false);
  notice = $state('');
  /** Giữ lại để lần vào phòng sau không phải gõ lại. */
  name = $state('');

  /** Đáp án đã chạm nhưng server chưa xác nhận. */
  #pending = $state.raw<Answer | null>(null);
  #token: string | null = readToken();
  #resend = false;
  readonly #socket: Socket<PlayerServerEvents, PlayerClientEvents>;

  constructor() {
    this.resuming = this.#token !== null;
    this.#socket = io('/play', {
      transports: ['websocket'],
      // Nối lại nhanh: câu hỏi chỉ kéo dài vài giây. Mặc định một lần nối treo mất tới 20 giây.
      timeout: 4000,
      reconnectionDelay: 300,
      reconnectionDelayMax: 1500,
      auth: (send) => send(this.#token ? { token: this.#token } : {}),
    });
    this.#socket.on('connect', () => {
      this.online = true;
      this.#resend = true;
      syncClock(() => this.#socket.timeout(PROBE_MS).emitWithAck('clock')).catch(() => undefined);
    });
    this.#socket.on('disconnect', (reason) => {
      this.online = false;
      // Socket.IO không tự nối lại khi chính server ngắt (server khởi động lại, bị mời ra).
      if (reason === 'io server disconnect' && !this.replaced) {
        setTimeout(() => this.#socket.connect(), 1000);
      }
    });
    this.#socket.on('connect_error', () => (this.online = false));
    this.#socket.on('state', (view) => this.#onState(view));
    this.#socket.on('bye', (reason) => this.#onBye(reason));
    document.addEventListener('visibilitychange', () => this.#onVisible());
  }

  /** Hiện lựa chọn ngay khi chạm, không chờ server. */
  get chosenId(): string | null {
    if (this.view?.answeredId) return this.view.answeredId;
    return this.#pending?.questionId === this.view?.question?.id
      ? (this.#pending?.optionId ?? null)
      : null;
  }

  async join(pin: string, name: string): Promise<string> {
    this.notice = '';
    try {
      const ack = await this.#socket.timeout(5000).emitWithAck('join', { pin, name });
      if (!ack.ok) return ack.error;
      this.#setToken(ack.token);
      return '';
    } catch {
      return 'Không kết nối được. Hãy kiểm tra Wi-Fi rồi thử lại.';
    }
  }

  answer(optionId: string): void {
    const question = this.view?.question;
    if (!question || this.chosenId) return;
    this.notice = '';
    this.#pending = { questionId: question.id, optionId };
    vibrate(20);
    this.#send();
  }

  /** Giành lại phòng từ tab khác. */
  takeOver(): void {
    this.replaced = false;
    this.#socket.connect();
  }

  leaveEnded(): void {
    this.view = null;
    this.notice = '';
  }

  #send(): void {
    const answer = this.#pending;
    // Khi mất mạng thì giữ lại, #onState sẽ gửi sau khi vào lại phòng.
    if (!answer || !this.#socket.connected) return;
    this.#socket.timeout(5000).emit('answer', answer, (timeout: Error | null, ack?: Ack) => {
      if (timeout || !ack || ack.ok || this.#pending !== answer) return;
      this.#pending = null;
      this.notice = ack.error;
    });
  }

  #onState(view: PlayerView): void {
    seedClock(view.now);
    if (view.step !== this.view?.step) this.notice = '';
    if (view.phase === 'reveal' && this.view?.phase === 'answering') {
      vibrate(view.result?.correct ? [40, 60, 40] : 120);
    }
    this.resuming = false;
    this.view = view;
    if (view.phase === 'ended') this.#setToken(null);
    if (view.answeredId || view.phase !== 'answering') this.#pending = null;
    else if (this.#resend) this.#send();
    this.#resend = false;
  }

  #onBye(reason: ByeReason): void {
    this.resuming = false;
    if (reason === 'replaced') {
      this.replaced = true;
      return;
    }
    this.#setToken(null);
    this.#pending = null;
    this.view = null;
    this.notice = BYE_MESSAGE[reason];
  }

  /** Điện thoại vừa mở khóa có thể giữ một kết nối đã chết mà chưa biết. */
  #onVisible(): void {
    if (document.hidden || this.replaced) return;
    if (!this.#socket.connected) {
      this.#socket.connect();
      return;
    }
    this.#socket.timeout(PROBE_MS).emit('clock', (timeout: Error | null) => {
      if (timeout) this.#socket.disconnect().connect();
    });
  }

  #setToken(token: string | null): void {
    this.#token = token;
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Trình duyệt chặn lưu trữ: vẫn chơi được, chỉ không vào lại được sau khi tải lại trang.
    }
  }
}

/** Có trên Android; iPhone không hỗ trợ và sẽ bỏ qua. */
function vibrate(pattern: number | number[]): void {
  if (!document.hidden) navigator.vibrate?.(pattern);
}

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
