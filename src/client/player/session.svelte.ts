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
const PENDING_TOKEN_KEY = 'ogiday.join-token';
const PROBE_MS = 2000;
/** Server thường xác nhận đáp án trong vài chục mili giây. */
const ANSWER_ACK_MS = 5000;

const BYE_MESSAGE: Record<Exclude<ByeReason, 'replaced'>, string> = {
  expired: 'Phòng trước đã đóng.',
  kicked: 'Chủ phòng đã mời bạn ra.',
};

type Answer = { questionId: string; optionId: string };
type JoinAttempt = { pin: string; name: string; token: string };
type PendingJoin = Pick<JoinAttempt, 'token' | 'pin'>;

/** Kết nối của người chơi: vào phòng, tự vào lại khi rớt mạng, và gửi đáp án. */
export class PlayerSession {
  view = $state.raw<PlayerView | null>(null);
  online = $state(true);
  /** Đang thử vào lại phòng cũ khi vừa mở trang. */
  resuming = $state(false);
  /** Người chơi đã mở phòng ở tab hoặc máy khác. */
  replaced = $state(false);
  notice = $state('');
  /**
   * Đã gửi đáp án nhưng quá hạn mà server chưa xác nhận. Giữ tới khi server nhận, kể cả trong
   * lúc tự gửi lại, để người chơi biết lần gửi đầu đã không tới thay vì thấy "Đang gửi…" mãi.
   */
  unconfirmed = $state(false);
  /** Giữ lại để lần vào phòng sau không phải gõ lại. */
  name = $state('');

  /** Đáp án đã chạm nhưng server chưa xác nhận. */
  #pending = $state.raw<Answer | null>(null);
  #attempt: symbol | undefined;
  #recoveringJoin = readPendingJoin();
  #token = this.#recoveringJoin?.token ?? readToken();
  #joining: JoinAttempt | undefined;
  #awaitingSnapshot = false;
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
      // Chưa ở trong phòng thì chưa cần kết nối; server cũng ngắt kết nối nằm không.
      autoConnect: this.#token !== null,
    });
    this.#socket.on('connect', () => {
      this.online = true;
      this.#awaitingSnapshot = true;
      syncClock(() => this.#socket.timeout(PROBE_MS).emitWithAck('clock')).catch(() => undefined);
    });
    this.#socket.on('disconnect', (reason) => {
      this.#attempt = undefined;
      // Chưa vào phòng thì mất kết nối không ảnh hưởng gì; lần bấm "Vào chơi" sẽ nối lại.
      this.online = !this.#inRoom;
      // Socket.IO không tự nối lại khi chính server ngắt (server khởi động lại, bị mời ra).
      if (reason === 'io server disconnect' && !this.replaced && this.#inRoom) {
        setTimeout(() => this.#socket.connect(), 1000);
      }
    });
    this.#socket.on('connect_error', () => (this.online = !this.#inRoom));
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
    const previous = this.#joining;
    const joining = previous?.pin === pin && previous.name === name
      ? previous
      : { pin, name, token: newToken() };
    if (previous && previous !== joining) this.#socket.disconnect();
    this.#joining = joining;
    // Giữ token và PIN đã nhập trong tab này, kể cả khi tải lại trước khi nhận phản hồi.
    storePendingJoin(joining);
    // Lệnh gửi khi chưa kết nối được giữ lại và gửi ngay khi nối xong.
    if (!this.#socket.connected) this.#socket.connect();
    try {
      const ack = await this.#socket.timeout(5000).emitWithAck('join', joining);
      if (this.#joining !== joining) return '';
      this.#joining = undefined;
      if (!ack.ok) {
        storePendingJoin(null);
        return ack.error;
      }
      this.#setToken(joining.token);
      updatePinInUrl(joining.pin);
      return '';
    } catch {
      if (this.#joining !== joining) return '';
      return 'Không kết nối được. Hãy kiểm tra Wi-Fi rồi thử lại.';
    }
  }

  answer(optionId: string): void {
    const view = this.view;
    if (view?.phase !== 'answering' || !view.question || view.answeredId) return;
    const { question } = view;
    const pending = this.#pending;
    if (pending?.questionId === question.id) {
      // Chỉ gửi lại đúng lựa chọn cũ, và chỉ khi lần trước chưa được xác nhận.
      if (pending.optionId === optionId && this.unconfirmed) this.#send();
      return;
    }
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
    updatePinInUrl(null);
    this.view = null;
    this.notice = '';
  }

  #send(): void {
    const answer = this.#pending;
    // Khi mất mạng thì giữ lại, #onState sẽ gửi sau khi vào lại phòng.
    if (!answer || this.#attempt || !this.#socket.connected || this.#awaitingSnapshot) return;
    const attempt = Symbol();
    this.#attempt = attempt;
    this.#socket.timeout(ANSWER_ACK_MS).emit('answer', answer, (timeout: Error | null, ack?: Ack) => {
      if (this.#attempt !== attempt) return;
      this.#attempt = undefined;
      if (timeout || !ack) {
        this.unconfirmed = true;
        // Socket vẫn báo đang nối nhưng gói tin không tới: nối lại, rồi #onState tự gửi lại.
        if (this.#socket.connected) this.#socket.disconnect().connect();
        return;
      }
      // Thành công thì server đã gửi trạng thái có `answeredId` ngay trước phản hồi này.
      if (ack.ok) return;
      this.#clearAnswer();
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
    this.name = view.name;
    if (this.#joining) {
      this.#setToken(this.#joining.token);
      updatePinInUrl(this.#joining.pin);
      this.#joining = undefined;
    } else if (this.#recoveringJoin) {
      const { token, pin } = this.#recoveringJoin;
      this.#setToken(token);
      if (pin) updatePinInUrl(pin);
    }
    if (view.phase === 'ended') {
      this.#setToken(null);
      // Phòng đã đóng: tải lại trang không được điền sẵn PIN của nó.
      updatePinInUrl(null);
    }
    const resumed = this.#awaitingSnapshot;
    this.#awaitingSnapshot = false;
    if (view.answeredId || view.phase !== 'answering' || this.#pending?.questionId !== view.question?.id) {
      this.#clearAnswer();
    } else if (resumed) {
      this.#send();
    }
  }

  #clearAnswer(): void {
    this.#pending = null;
    this.#attempt = undefined;
    this.unconfirmed = false;
  }

  #onBye(reason: ByeReason): void {
    this.resuming = false;
    if (reason === 'replaced') {
      this.replaced = true;
      return;
    }
    this.#joining = undefined;
    this.#setToken(null);
    this.#clearAnswer();
    // Như khi trận kết thúc. Bị mời ra thì phòng vẫn còn, nên giữ PIN để xin vào lại.
    if (reason === 'expired') updatePinInUrl(null, true);
    this.view = null;
    this.notice = BYE_MESSAGE[reason];
  }

  /** Điện thoại vừa mở khóa có thể giữ một kết nối đã chết mà chưa biết. */
  #onVisible(): void {
    if (document.hidden || this.replaced || !this.#inRoom) return;
    if (!this.#socket.connected) {
      this.#socket.connect();
      return;
    }
    const id = this.#socket.id;
    this.#socket.timeout(PROBE_MS).emit('clock', (timeout: Error | null) => {
      if (timeout && this.#inRoom && this.#socket.connected && this.#socket.id === id) {
        this.#socket.disconnect().connect();
      }
    });
  }

  /** Đang có chỗ trong một phòng, nên cần giữ kết nối. */
  get #inRoom(): boolean {
    return this.#token !== null;
  }

  #setToken(token: string | null): void {
    const previous = this.#token;
    this.#token = token;
    this.#recoveringJoin = null;
    storePendingJoin(null);
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      // Tab có phiên cũ không được xóa token mới mà một tab khác đã lưu.
      else if (previous && localStorage.getItem(TOKEN_KEY) === previous) localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Trình duyệt chặn lưu trữ: vẫn chơi được trong tab hiện tại.
    }
  }
}

function updatePinInUrl(pin: string | null, onlyJoined = false): void {
  const url = new URL(location.href);
  const current = url.searchParams.get('pin');
  const state = history.state as { ogidayJoinedPin?: string | null } | null;
  // PIN xác nhận thuộc mục lịch sử của trang hiện tại. QR mới có mục riêng, dù token lưu từ phòng cũ.
  if (onlyJoined && (!current || state?.ogidayJoinedPin !== current)) return;
  if (current === pin && (state?.ogidayJoinedPin ?? null) === pin) return;
  if (pin === null) url.searchParams.delete('pin');
  else url.searchParams.set('pin', pin);
  history.replaceState({ ...state, ogidayJoinedPin: pin }, '', url);
}

function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

function storePendingJoin(joining: PendingJoin | null): void {
  try {
    if (joining) sessionStorage.setItem(PENDING_TOKEN_KEY, `${joining.token}:${joining.pin}`);
    else sessionStorage.removeItem(PENDING_TOKEN_KEY);
  } catch {
    // Trình duyệt chặn lưu trữ: vẫn chơi được, chỉ không vào lại được sau khi tải lại trang.
  }
}

function readPendingJoin(): PendingJoin | null {
  try {
    // Các bản cũ chỉ lưu token. Vẫn nối lại được, nhưng không có PIN để cập nhật URL.
    const stored = sessionStorage.getItem(PENDING_TOKEN_KEY);
    const [token, pin = ''] = stored?.split(':', 2) ?? [];
    return token ? { token, pin } : null;
  } catch {
    return null;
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
