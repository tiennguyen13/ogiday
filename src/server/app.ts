import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { IMAGE_MAX_BYTES } from '../shared/quiz.ts';
import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import { authRoutes, requireHost } from './http/auth.ts';
import {
  requireHostMachine,
  requireKnownHost,
  requireSameOrigin,
  socketAddress,
  type RemoteAddress,
} from './http/guards.ts';
import { securityHeaders } from './http/headers.ts';
import { libraryRoutes } from './http/library.ts';
import { htmlPage } from './http/pages.ts';
import { uploadsDir } from './media.ts';

export function createApp(
  config: Config,
  db: Db,
  remoteAddress: RemoteAddress = socketAddress(config),
  isGameInUse: (id: string) => boolean = () => false,
) {
  const app = new Hono();
  const hostOnly = requireHostMachine(config, remoteAddress);

  app.use(securityHeaders);
  app.use(requireKnownHost(config));
  app.use(requireSameOrigin);

  const limit = (maxSize: number, error: string) =>
    bodyLimit({ maxSize, onError: (c) => c.json({ error }, 413) });
  const imageLimit = limit(IMAGE_MAX_BYTES, 'Ảnh lớn quá 5 MB. Hãy chọn ảnh nhỏ hơn.');
  const quizLimit = limit(1024 * 1024, 'Bộ câu hỏi quá lớn.');
  const defaultLimit = limit(64 * 1024, 'Nội dung gửi lên quá lớn.');
  app.use('/api/*', (c, next) => {
    if (c.req.path === '/api/host/media') return imageLimit(c, next);
    if (c.req.path.startsWith('/api/host/quizzes')) return quizLimit(c, next);
    return defaultLimit(c, next);
  });
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.use('/api/host/*', hostOnly);
  app.route('/api/host', authRoutes(db, remoteAddress));
  // Đăng ký sau authRoutes: mọi thứ từ đây trở xuống đều cần đăng nhập.
  app.use('/api/host/*', requireHost(db));
  app.route('/api/host', libraryRoutes(config, db, isGameInUse));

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

  // Người chơi cần xem ảnh nên route này mở. Tên file là số ngẫu nhiên, không đoán được.
  app.get(
    '/media/:file{[0-9a-f]{24}\\.webp}',
    serveStatic({
      root: uploadsDir(config.dataDir),
      rewriteRequestPath: (path) => path.replace('/media', ''),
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
