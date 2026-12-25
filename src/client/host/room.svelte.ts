import { io, type Socket } from 'socket.io-client';
import type { HostClientEvents, HostCommand, HostServerEvents, HostState } from '../../shared/game.ts';
import { seedClock, syncClock } from '../ui/clock.ts';
import { viewTransition } from '../ui/motion.ts';

/** Kết nối điều khiển của host. `state` là undefined khi chưa tải, null khi chưa mở phòng. */
export class HostRoom {
  state = $state.raw<HostState | null>();
  online = $state(true);
  error = $state('');
  /** Thông báo từ server không gắn với phòng đang mở; host tự đóng. */
  notice = $state('');
  #latest: HostState | null = null;
  readonly #socket: Socket<HostServerEvents, HostClientEvents>;

  constructor(onUnauthorized: () => void) {
    this.#socket = io('/host', { transports: ['websocket'], timeout: 4000, reconnectionDelayMax: 1500 });
    this.#socket.on('connect', () => {
      this.online = true;
      this.error = '';
      syncClock(() => this.#socket.timeout(2000).emitWithAck('clock')).catch(() => undefined);
    });
    this.#socket.on('disconnect', (reason) => {
      this.online = false;
      // Server khởi động lại, hoặc phiên hết hạn. Nối lại sẽ cho biết là trường hợp nào.
      if (reason === 'io server disconnect') setTimeout(() => this.#socket.connect(), 500);
    });
    this.#socket.on('connect_error', (error) => {
      this.online = false;
      if (error.message === 'unauthorized') onUnauthorized();
    });
    this.#socket.on('state', (state) => this.#onState(state));
    this.#socket.on('notice', (message) => (this.notice = message));
  }

  #onState(next: HostState | null): void {
    if (next) seedClock(next.game.now);
    this.#latest = next;
    // View transition chạy trễ một nhịp, nên luôn lấy trạng thái mới nhất tại lúc đó.
    const apply = () => (this.state = this.#latest);
    const stepChanged = next && this.state && next.game.step !== this.state.game.step;
    if (stepChanged) viewTransition(apply);
    else apply();
  }

  /** Trả về true nếu server đã nhận; nếu không thì `error` có lý do. */
  async send(command: HostCommand): Promise<boolean> {
    this.error = '';
    // Chỉ chặn khi đã biết là mất kết nối. Lúc trang vừa mở, socket chưa kịp nối mà thư viện đã
    // hiện; lệnh khi đó được giữ lại và gửi ngay khi nối xong (vẫn có hạn 5 giây).
    if (!this.online) {
      this.error = 'Mất kết nối với server. Hãy thử lại sau khi nối lại.';
      return false;
    }
    try {
      const ack = await this.#socket.timeout(5000).emitWithAck('command', command);
      if (!ack.ok) this.error = ack.error;
      return ack.ok;
    } catch {
      this.error = 'Server chưa phản hồi. Hãy thử lại.';
      return false;
    }
  }

  close(): void {
    this.#socket.disconnect();
  }
}
