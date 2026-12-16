import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import { authRoutes } from './http/auth.ts';
import {
  requireHostMachine,
  requireKnownHost,
  requireSameOrigin,
  socketAddress,
  type RemoteAddress,
} from './http/guards.ts';
import { securityHeaders } from './http/headers.ts';
import { htmlPage } from './http/pages.ts';

export function createApp(config: Config, db: Db, remoteAddress: RemoteAddress = socketAddress) {
  const app = new Hono();
  const hostOnly = requireHostMachine(config, remoteAddress);

  app.use(securityHeaders);
  app.use(requireKnownHost(config));
  app.use(requireSameOrigin);

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 64 * 1024,
      onError: (c) => c.json({ error: 'Nội dung gửi lên quá lớn.' }, 413),
    }),
  );
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.use('/api/host/*', hostOnly);
  app.route('/api/host', authRoutes(db, remoteAddress));

  // HTML chỉ được trả qua hai route dưới, nên không thể vòng qua hostOnly bằng /host.html.
  app.get('/', htmlPage(config.clientDir, 'index.html'));
  app.get('/host', hostOnly, htmlPage(config.clientDir, 'host.html'));
  app.use('/assets/*', compress());
  app.get(
    '/assets/*',
    serveStatic({
      root: config.clientDir,
      onFound: (_path, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable'),
    }),
  );

  app.notFound((c) => c.json({ error: 'Không tìm thấy.' }, 404));
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: 'Server gặp lỗi. Hãy thử lại.' }, 500);
  });
  return app;
}
