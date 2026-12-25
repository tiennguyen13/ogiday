import { createHash, randomBytes } from 'node:crypto';
import { eq, lte } from 'drizzle-orm';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { parse as parseCookie } from 'hono/utils/cookie';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { PASSWORD_MAX, PASSWORD_MIN, type HostSession } from '../../shared/auth.ts';
import type { Db } from '../db/index.ts';
import { hostCredentials, hostSessions } from '../db/schema.ts';
import { isLocal, type RemoteAddress } from './guards.ts';
import { hashPassword, PasswordBusyError, verifyPassword } from './password.ts';
import { RateLimiter } from './rate-limit.ts';

const COOKIE = 'quiz_host';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

const newPassword = z.object({ password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX) });
const anyPassword = z.object({ password: z.string().min(1).max(PASSWORD_MAX) });

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Nhận header Cookie thô để dùng chung cho HTTP và WebSocket. */
export function hasHostSession(db: Db, cookieHeader: string | undefined): boolean {
  const token = parseCookie(cookieHeader ?? '', COOKIE)[COOKIE];
  if (!token) return false;
  const session = db
    .select()
    .from(hostSessions)
    .where(eq(hostSessions.tokenHash, sha256(token)))
    .get();
  return session !== undefined && session.expiresAt.getTime() > Date.now();
}

function startSession(c: Context, db: Db): void {
  const token = randomBytes(32).toString('base64url');
  db.delete(hostSessions).where(lte(hostSessions.expiresAt, new Date())).run();
  db.insert(hostSessions)
    .values({ tokenHash: sha256(token), expiresAt: new Date(Date.now() + SESSION_MS) })
    .run();
  // Không đặt Secure: app chạy HTTP, và Safari từ chối cookie Secure trên http://localhost.
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: SESSION_MS / 1000,
  });
}

export function requireHost(db: Db): MiddlewareHandler {
  return async (c, next) => {
    if (!hasHostSession(db, c.req.header('cookie'))) return c.json({ error: 'Bạn cần đăng nhập.' }, 401);
    await next();
  };
}

export function authRoutes(db: Db, remoteAddress: RemoteAddress) {
  const attempts = new RateLimiter(5, 60_000);
  const credential = () => db.select().from(hostCredentials).get();

  return new Hono()
    .onError((error, c) => {
      if (!(error instanceof PasswordBusyError)) throw error;
      c.header('Retry-After', '2');
      return c.json({ error: 'Máy chủ đang bận. Hãy thử lại sau vài giây.' }, 503);
    })
    .get('/session', (c) =>
      c.json<HostSession>({
        configured: credential() !== undefined,
        authenticated: hasHostSession(db, c.req.header('cookie')),
      }),
    )
    .post('/setup', async (c) => {
      // Luôn chỉ từ máy host, kể cả khi bật ALLOW_LAN_HOST, để người khác không đặt trước.
      if (!isLocal(c, remoteAddress)) {
        return c.json({ error: 'Hãy đặt mật khẩu trên máy chạy server.' }, 403);
      }
      if (credential()) return c.json({ error: 'Mật khẩu đã được đặt trước đó. Hãy tải lại trang để đăng nhập.' }, 409);
      const body = newPassword.safeParse(await c.req.json().catch(() => null));
      if (!body.success) {
        return c.json({ error: `Mật khẩu cần từ ${PASSWORD_MIN} đến ${PASSWORD_MAX} ký tự.` }, 400);
      }
      const passwordHash = await hashPassword(body.data.password);
      const result = db
        .insert(hostCredentials)
        .values({ id: 1, passwordHash, createdAt: new Date() })
        .onConflictDoNothing()
        .run();
      if (result.changes === 0) return c.json({ error: 'Mật khẩu đã được đặt trước đó. Hãy tải lại trang để đăng nhập.' }, 409);
      startSession(c, db);
      return c.json<HostSession>({ configured: true, authenticated: true }, 201);
    })
    .post('/login', async (c) => {
      const key = remoteAddress(c) ?? 'unknown';
      const wait = attempts.hit(key);
      if (wait > 0) {
        c.header('Retry-After', String(wait));
        return c.json({ error: `Thử sai quá nhiều lần. Hãy đợi ${wait} giây.` }, 429);
      }
      const body = anyPassword.safeParse(await c.req.json().catch(() => null));
      const stored = credential();
      if (!body.success || !stored || !(await verifyPassword(body.data.password, stored.passwordHash))) {
        return c.json({ error: 'Mật khẩu không đúng. Hãy thử lại.' }, 401);
      }
      attempts.clear(key);
      startSession(c, db);
      return c.json<HostSession>({ configured: true, authenticated: true });
    })
    .post('/logout', (c) => {
      const token = getCookie(c, COOKIE);
      if (token) db.delete(hostSessions).where(eq(hostSessions.tokenHash, sha256(token))).run();
      deleteCookie(c, COOKIE, { path: '/' });
      return c.body(null, 204);
    });
}
