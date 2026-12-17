let offset = 0;
let synced = false;

/**
 * Ước lượng tạm từ tin đầu tiên của server, dùng cho tới khi `syncClock` đo xong. Nhờ vậy
 * đồng hồ đã gần đúng ngay lúc màn hình đầu tiên hiện ra sau khi tải lại trang.
 */
export function seedClock(now: number): void {
  if (!synced) offset = now - Date.now();
}

/**
 * Ước lượng độ lệch giữa giờ máy này và giờ server. Lấy mẫu có thời gian khứ hồi ngắn
 * nhất, vì mẫu đó ít bị nhiễu bởi Wi-Fi nhất.
 */
export async function syncClock(ask: () => Promise<number>): Promise<void> {
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const sent = Date.now();
    const server = await ask();
    const roundTrip = Date.now() - sent;
    if (roundTrip < best) {
      best = roundTrip;
      offset = server - (sent + roundTrip / 2);
      synced = true;
    }
  }
}

export const serverNow = () => Date.now() + offset;
