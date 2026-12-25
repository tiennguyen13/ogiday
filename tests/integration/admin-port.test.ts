import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/server/config.ts';
import { joinUrls, lanAddresses } from '../../src/server/http/network.ts';

const lan = lanAddresses()[0];

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await new Promise((done) => probe.once('listening', done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

/** Gọi qua IP LAN nhưng ghi Host là localhost, đúng như request đi qua NAT của Docker. */
function viaNat(port: number, path: string, method = 'GET', body = ''): Promise<{ status: number; cookie: string }> {
  const name = `localhost:${port}`;
  return new Promise((done, fail) => {
    const req = request(
      { host: lan, port, path, method, headers: { host: name, origin: `http://${name}` } },
      (res) => {
        res.resume();
        done({ status: res.statusCode ?? 0, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] ?? '' });
      },
    );
    req.on('error', fail);
    req.end(body);
  });
}

// Cần một địa chỉ không phải loopback để giả lập NAT.
describe.skipIf(!lan)('cổng quản trị khi chạy trong Docker', () => {
  let server: ChildProcess;
  let port: number;
  let adminPort: number;
  let dataDir: string;

  beforeEach(async () => {
    [port, adminPort] = [await freePort(), await freePort()];
    server = spawn(process.execPath, ['src/server/main.ts'], {
      cwd: resolve(import.meta.dirname, '../..'),
      env: {
        ...process.env,
        PORT: String(port),
        ADMIN_PORT: String(adminPort),
        DATA_DIR: (dataDir = mkdtempSync(join(tmpdir(), 'quiz-admin-'))),
      },
      stdio: 'ignore',
    });
    for (let i = 0; i < 50; i++) {
      if (await fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false)) break;
      await new Promise((done) => setTimeout(done, 100));
    }
  });
  afterEach(async () => {
    server.kill();
    await new Promise((done) => server.once('exit', done));
    rmSync(dataDir, { recursive: true, force: true });
  });

  const connectHost = (to: number, cookie: string) =>
    new Promise<string>((done) => {
      const socket = io(`http://${lan}:${to}/host`, {
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { host: `localhost:${to}`, origin: `http://localhost:${to}`, cookie },
      });
      socket.on('connect', () => (done('connected'), socket.disconnect()));
      socket.on('connect_error', (error) => done(error.message));
    });

  it('chỉ cổng quản trị mở được trang host, kể cả khi giả Host là localhost', async () => {
    const password = JSON.stringify({ password: 'mật khẩu rất dài' });
    expect((await viaNat(port, '/api/host/session')).status).toBe(403);
    expect((await viaNat(port, '/api/host/setup', 'POST', password)).status).toBe(403);
    expect((await viaNat(adminPort, '/api/host/session')).status).toBe(200);
    const { status, cookie } = await viaNat(adminPort, '/api/host/setup', 'POST', password);
    expect(status).toBe(201);
    expect(await connectHost(adminPort, cookie)).toBe('connected');
    expect(await connectHost(port, cookie)).toBe('unauthorized');
  });
});

it('PUBLIC_HOST thay cho IP tự dò và được nhận là địa chỉ hợp lệ', () => {
  const config = loadConfig({ PUBLIC_HOST: '192.168.1.5, Quiz.lan', EXTRA_HOSTS: 'khac' });
  expect(joinUrls(config)).toEqual(['http://192.168.1.5:3000', 'http://quiz.lan:3000']);
  expect(config.extraHosts).toEqual(['khac', '192.168.1.5', 'quiz.lan']);
});

it('từ chối cấu hình cổng sai', () => {
  expect(() => loadConfig({ ADMIN_PORT: '3000' })).toThrow('phải khác');
  expect(() => loadConfig({ ADMIN_PORT: 'abc' })).toThrow('ADMIN_PORT');
  expect(loadConfig({ ADMIN_PORT: '' }).adminPort).toBeNull();
});
