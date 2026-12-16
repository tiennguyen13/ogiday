let offset = 0;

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
    }
  }
}

export const serverNow = () => Date.now() + offset;
