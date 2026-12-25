/** Trạng thái toàn màn hình, gồm cả khi người dùng thoát bằng phím Esc. */
class Fullscreen {
  active = $state(document.fullscreenElement !== null);
  readonly supported = document.fullscreenEnabled;

  constructor() {
    document.addEventListener('fullscreenchange', () => {
      this.active = document.fullscreenElement !== null;
    });
  }

  toggle(): void {
    const change = this.active
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(() => undefined);
  }
}

export const fullscreen = new Fullscreen();

/**
 * Giữ màn hình sáng trong lúc mở phòng. Chỉ có trên localhost hoặc HTTPS; không có thì thôi.
 * Trình duyệt tự nhả khóa khi ẩn tab, nên phải xin lại. Trả về hàm dọn dẹp.
 */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | undefined;
  let requesting = false;
  let stopped = false;
  const request = async () => {
    // Lúc mở trang và lúc hiện lại tab có thể gọi cùng lúc; chỉ giữ một khóa.
    if (document.hidden || stopped || requesting || (lock && !lock.released)) return;
    if (!('wakeLock' in navigator)) return;
    requesting = true;
    try {
      const next = await navigator.wakeLock.request('screen');
      if (stopped) await next.release();
      else lock = next;
    } catch {
      // Pin yếu hoặc bị hệ điều hành từ chối.
    } finally {
      requesting = false;
    }
  };
  void request();
  document.addEventListener('visibilitychange', request);
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', request);
    void lock?.release();
  };
}
