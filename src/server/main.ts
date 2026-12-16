import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { lanAddresses } from './http/network.ts';
import { removeOrphanImages } from './media.ts';
import { attachRealtime } from './realtime/index.ts';

const config = loadConfig();
const db = openDb(config.dataDir);
const app = createApp(config, db);
removeOrphanImages(db, config.dataDir).catch((error: unknown) => console.error(error));

const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
  console.log(`\n  Trang host:   http://localhost:${config.port}/host`);
  for (const ip of lanAddresses()) console.log(`  Người chơi:   http://${ip}:${config.port}`);
  if (config.allowLanHost) {
    console.warn('\n  Cảnh báo: ALLOW_LAN_HOST đang bật, mật khẩu host có thể bị nghe lén trong Wi-Fi.');
  }
  console.log();
});

// serve() trả về http.Server vì không cấu hình HTTP/2.
const io = attachRealtime(server as Server, { config, db });

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Cổng ${config.port} đang được dùng. Thử: PORT=3001 pnpm start`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    // Đóng Socket.IO cũng đóng luôn HTTP server.
    void io.close().finally(() => {
      db.close();
      process.exit(0);
    });
    if ('closeAllConnections' in server) server.closeAllConnections();
  });
}
