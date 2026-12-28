import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { openDb } from '../../src/server/db/index.ts';
import { hostCredentials, hostSessions } from '../../src/server/db/schema.ts';

const PASSWORD = 'mật khẩu rất dài';
const HOST = 'localhost:3000';
const clientDir = mkdtempSync(join(tmpdir(), 'quiz-client-'));
writeFileSync(join(clientDir, 'index.html'), '<script nonce="__CSP_NONCE__"></script>');
writeFileSync(join(clientDir, 'host.html'), 'trang host');
afterAll(() => rmSync(clientDir, { recursive: true, force: true }));

type Options = { method?: string; body?: unknown; headers?: Record<string, string>; from?: string };

function setup(overrides: { allowLanHost?: boolean } = {}) {
  const db = openDb(null);
  let address = '127.0.0.1';
  const app = createApp(
    { ...loadConfig({}), clientDir, extraHosts: ['quiz.lan'], ...overrides },
    db,
    () => address,
  );
  const request = (path: string, { method = 'GET', body, headers, from = '127.0.0.1' }: Options = {}) => {
    address = from;
    return app.request(path, {
      method,
      headers: {
        host: HOST,
        ...(method !== 'GET' && { origin: `http://${HOST}` }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  };
  const post = (path: string, body?: unknown, options: Options = {}) =>
    request(path, { ...options, method: 'POST', body });
  return { db, request, post };
}

const cookieOf = (res: Response) => res.headers.get('set-cookie')?.split(';')[0] ?? '';

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe('mật khẩu host', () => {
  it('đặt mật khẩu, mở phiên, đăng xuất rồi đăng nhập lại', async () => {
    expect(await (await t.request('/api/host/session')).json()).toEqual({
      configured: false,
      authenticated: false,
    });

    const created = await t.post('/api/host/setup', { password: PASSWORD });
    expect(created.status).toBe(201);
    expect(created.headers.get('set-cookie')).toMatch(/HttpOnly/);
    expect(created.headers.get('set-cookie')).toMatch(/SameSite=Strict/);
    const headers = { cookie: cookieOf(created) };
    expect(await (await t.request('/api/host/session', { headers })).json()).toMatchObject({
      authenticated: true,
    });

    expect((await t.post('/api/host/logout', undefined, { headers })).status).toBe(204);
    expect(await (await t.request('/api/host/session', { headers })).json()).toMatchObject({
      authenticated: false,
    });
    expect((await t.post('/api/host/login', { password: PASSWORD })).status).toBe(200);
  });

  it('không lưu mật khẩu hay token ở dạng gốc', async () => {
    const res = await t.post('/api/host/setup', { password: PASSWORD });
    const token = cookieOf(res).split('=')[1] ?? '';
    expect(token.length).toBeGreaterThan(40);
    expect(t.db.select().from(hostCredentials).get()?.passwordHash).not.toContain(PASSWORD);
    expect(t.db.select().from(hostSessions).get()?.tokenHash).not.toBe(token);
  });

  it('từ chối mật khẩu ngắn và lần đặt thứ hai', async () => {
    expect((await t.post('/api/host/setup', { password: 'ngắn' })).status).toBe(400);
    expect((await t.post('/api/host/setup', { password: PASSWORD })).status).toBe(201);
    expect((await t.post('/api/host/setup', { password: 'mật khẩu khác nữa' })).status).toBe(409);
  });

  it('không nhận phiên đã hết hạn', async () => {
    const headers = { cookie: cookieOf(await t.post('/api/host/setup', { password: PASSWORD })) };
    t.db.update(hostSessions).set({ expiresAt: new Date(Date.now() - 1) }).run();
    expect(await (await t.request('/api/host/session', { headers })).json()).toMatchObject({
      authenticated: false,
    });
  });

  it('nhiều lượt đăng nhập cùng lúc thì băm lần lượt, lượt dư được báo bận', async () => {
    await t.post('/api/host/setup', { password: PASSWORD });
    const statuses = await Promise.all(
      Array.from({ length: 5 }, (_, i) => t.post('/api/host/login', { password: PASSWORD }, { from: `127.0.0.${i + 2}` })),
    ).then((list) => list.map((res) => res.status).sort());
    expect(statuses).toEqual([200, 200, 200, 503, 503]);
  });

  it('khóa tạm sau 5 lần thử sai', async () => {
    await t.post('/api/host/setup', { password: PASSWORD });
    for (let i = 0; i < 5; i++) {
      expect((await t.post('/api/host/login', { password: 'sai' })).status).toBe(401);
    }
    const blocked = await t.post('/api/host/login', { password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('chặn truy cập', () => {
  it('tải lại trang host dùng asset của bản build mới khi server vẫn đang chạy', async () => {
    const path = join(clientDir, 'host.html');
    expect(await (await t.request('/host')).text()).toBe('trang host');
    try {
      writeFileSync(path, '<script src="/assets/host-moi.js" nonce="__CSP_NONCE__"></script>');
      const response = await t.request('/host');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toContain('/assets/host-moi.js');
    } finally {
      writeFileSync(path, 'trang host');
    }
  });
  const lan = { from: '192.168.1.50' };

  it('máy khác trong LAN không mở được trang và API host', async () => {
    for (const path of ['/host', '/api/host/session']) {
      expect((await t.request(path, lan)).status).toBe(403);
    }
    expect((await t.request('/', lan)).status).toBe(200);
    expect((await t.request('/host.html')).status).toBe(404);
  });

  it('request từ localhost nhưng mang tên máy khác không được coi là máy host', async () => {
    expect((await t.request('/host', { headers: { host: 'quiz.lan' } })).status).toBe(403);
  });

  it('ALLOW_LAN_HOST mở trang host nhưng vẫn cấm đặt mật khẩu từ xa', async () => {
    t = setup({ allowLanHost: true });
    expect((await t.request('/host', lan)).status).toBe(200);
    expect((await t.post('/api/host/setup', { password: PASSWORD }, lan)).status).toBe(403);
  });

  it('từ chối tên máy lạ (DNS rebinding)', async () => {
    for (const host of ['evil.example', 'localhost.evil.example', '']) {
      expect((await t.request('/', { headers: { host } })).status).toBe(421);
    }
  });

  it('từ chối request ghi từ trang khác hoặc thiếu Origin', async () => {
    for (const origin of ['http://evil.example', 'http://localhost:9999', 'null', '']) {
      const res = await t.post('/api/host/setup', { password: PASSWORD }, { headers: { origin } });
      expect(res.status).toBe(403);
    }
  });

  it('từ chối nội dung quá lớn', async () => {
    const res = await t.post('/api/host/setup', { password: 'a'.repeat(70_000) });
    expect(res.status).toBe(413);
  });
});

describe('security headers', () => {
  it('mỗi trang có nonce riêng khớp với CSP', async () => {
    const pages = await Promise.all([t.request('/'), t.request('/')]);
    const nonces = await Promise.all(
      pages.map(async (res) => {
        const nonce = /nonce="([^"]+)"/.exec(await res.text())?.[1] ?? '';
        expect(res.headers.get('content-security-policy')).toContain(`'nonce-${nonce}'`);
        return nonce;
      }),
    );
    expect(nonces[0]).not.toBe('__CSP_NONCE__');
    expect(nonces[0]).not.toBe(nonces[1]);
  });

  it('phản hồi lỗi cũng có header bảo vệ', async () => {
    const res = await t.request('/khong-co');
    expect(res.status).toBe(404);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
});
