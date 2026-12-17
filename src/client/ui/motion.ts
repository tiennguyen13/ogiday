import { flushSync } from 'svelte';

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Chạy `update` trong một view transition. Trình duyệt chưa hỗ trợ, trang đang ẩn hoặc người
 * dùng chọn giảm chuyển động thì cập nhật ngay.
 */
export function viewTransition(update: () => void): void {
  if (!document.startViewTransition || document.hidden || reducedMotion()) {
    update();
    return;
  }
  const transition = document.startViewTransition(() => {
    update();
    flushSync();
  });
  // Bị bỏ dở khi có transition mới là bình thường; nội dung vẫn được cập nhật.
  transition.ready.catch(() => undefined);
  transition.finished.catch(() => undefined);
}
