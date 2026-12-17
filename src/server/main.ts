import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:net';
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
const app = createApp(config, db);
removeOrphanImages(db, config.dataDir).catch((error: unknown) => console.error(error));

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

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    admin?.close();
    // Đóng Socket.IO cũng đóng luôn HTTP server.
    void io.close().finally(() => {
      db.close();
      process.exit(0);
    });
    if ('closeAllConnections' in server) server.closeAllConnections();
  });
}
