import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { lanAddresses } from './http/network.ts';

const config = loadConfig();
const db = openDb(config.dataDir);
const app = createApp(config, db);

const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
  console.log(`\n  Trang host:   http://localhost:${config.port}/host`);
  for (const ip of lanAddresses()) console.log(`  Người chơi:   http://${ip}:${config.port}`);
  if (config.allowLanHost) {
    console.warn('\n  Cảnh báo: ALLOW_LAN_HOST đang bật, mật khẩu host có thể bị nghe lén trong Wi-Fi.');
  }
  console.log();
});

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
    server.close(() => {
      db.close();
      process.exit(0);
    });
    if ('closeAllConnections' in server) server.closeAllConnections();
  });
}
