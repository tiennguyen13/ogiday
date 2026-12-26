import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { joinUrls } from './http/network.ts';
import { removeOrphanImages, uploadsDir } from './media.ts';
import { attachRealtime } from './realtime/index.ts';

const config = loadConfig();
const db = openDb(config.dataDir);
mkdirSync(uploadsDir(config.dataDir), { recursive: true });
const app = createApp(config, db, undefined, (id): boolean => io.isGameInUse(id));
// Dọn trước khi nhận yêu cầu lưu bộ có thể đang dùng một ảnh cũ chưa được tham chiếu.
await removeOrphanImages(db, config.dataDir).catch((error: unknown) => console.error(error));

const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
  console.log(`\n  Trang host:   http://localhost:${config.adminPort ?? config.port}/host`);
  for (const url of joinUrls(config)) console.log(`  Người chơi:   ${url}`);
  if (config.allowLanHost) {
    console.warn('\n  Cảnh báo: ALLOW_LAN_HOST đang bật, mật khẩu host có thể bị nghe lén trong Wi-Fi.');
  }
  console.log();
});

// serve() trả về http.Server vì không cấu hình HTTP/2.
const io = attachRealtime(server as Server, { config, db });
const imageCleanup = setInterval(() => {
  if (!io.canCleanImages()) return;
  void removeOrphanImages(db, config.dataDir, io.canCleanImages).catch(console.error);
}, 12 * 60 * 60 * 1000).unref();

// Cổng thứ hai chuyển kết nối vào cùng HTTP server; `clientAddress` phân biệt theo cổng.
const admin =
  config.adminPort === null
    ? null
    : createServer((socket) => server.emit('connection', socket)).listen(config.adminPort, '0.0.0.0');

function onListenError(error: NodeJS.ErrnoException & { port?: number }): void {
  if (error.code === 'EADDRINUSE') {
    console.error(`Cổng ${error.port} đang được dùng. Thử: PORT=3100 pnpm start`);
  } else {
    console.error(error);
  }
  process.exit(1);
}
server.on('error', onListenError);
admin?.on('error', onListenError);

/**
 * Thời gian cho request HTTP đang chạy và lệnh đóng WebSocket hoàn tất. Cộng với lúc chờ lưu lịch
 * sử (tối đa 2,5 giây) vẫn dưới 10 giây Docker chờ trước khi giết hẳn.
 */
const CLOSE_GRACE_MS = 5000;

/** pnpm và Docker có thể chuyển tiếp cùng một tín hiệu hai lần; lần sau chờ chung lần đầu. */
let stopping: Promise<void> | undefined;
const shutdown = () => (stopping ??= stop());
async function stop(): Promise<void> {
  clearInterval(imageCleanup);
  // Bắt đầu lưu nốt lịch sử trước, để từ đây realtime giữ hàng chờ tới khi ghi xong hoặc hết hạn.
  const draining = io.drainHistory();
  // Ngừng nhận kết nối mới ngay. Node đóng luôn các kết nối keep-alive đang rảnh, còn request
  // đang chạy thì được làm xong. Cổng quản trị chỉ chuyển kết nối sang HTTP server, và HTTP
  // server không đếm các kết nối đó khi chờ đóng, nên phải chờ cả hai.
  const listenersClosed = Promise.all([
    new Promise<void>((resolve) => server.close(() => resolve())),
    admin && new Promise<void>((resolve) => admin.close(() => resolve())),
  ]);
  try {
    await draining;
  } finally {
    // Ngắt người chơi và host, rồi chờ hai cổng đóng hẳn trong thời hạn. Điện thoại vừa rớt
    // Wi-Fi không đáp lệnh đóng WebSocket và có thể giữ server tới 30 giây, nên hết hạn thì cắt
    // mọi kết nối còn lại; process.exit sau đó đóng nốt các WebSocket. Không chờ promise của
    // io.close(): HTTP server có thể đã đóng xong trước khi nó kịp đăng ký, và khi đó nó treo mãi.
    void io.close();
    await Promise.race([listenersClosed, delay(CLOSE_GRACE_MS)]);
    if ('closeAllConnections' in server) server.closeAllConnections();
    db.close();
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown()
      .catch((error: unknown) => {
        console.error(error);
        process.exitCode = 1;
      })
      .finally(() => process.exit());
  });
}
