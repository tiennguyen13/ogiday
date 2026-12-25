import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await new Promise((done) => probe.once('listening', done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

describe('tắt server', () => {
  let server: ChildProcess;
  let exited: Promise<number | null>;
  let port: number;
  let adminPort: number;
  let dataDir: string;

  beforeEach(async () => {
    [port, adminPort] = [await freePort(), await freePort()];
    dataDir = mkdtempSync(join(tmpdir(), 'quiz-shutdown-'));
    server = spawn(process.execPath, ['src/server/main.ts'], {
      cwd: resolve(import.meta.dirname, '../..'),
      env: { ...process.env, PORT: String(port), ADMIN_PORT: String(adminPort), DATA_DIR: dataDir },
      stdio: 'ignore',
    });
    exited = new Promise((done) => server.once('exit', done));
    for (let i = 0; i < 50; i++) {
      const ready = (to: number) => fetch(`http://localhost:${to}/api/health`).then((r) => r.ok, () => false);
      if ((await ready(port)) && (await ready(adminPort))) break;
      await new Promise((done) => setTimeout(done, 100));
    }
  });
  afterEach(async () => {
    server.kill('SIGKILL');
    await exited;
    rmSync(dataDir, { recursive: true, force: true });
  });

  // Cổng quản trị chuyển kết nối sang cùng HTTP server, nhưng server đó không đếm các kết nối
  // này khi chờ đóng. Gửi dở qua cổng quản trị trong lúc cổng chính rảnh để kiểm tra cả hai.
  it.each([
    ['cổng chính', () => port],
    ['cổng quản trị', () => adminPort],
  ])('làm xong request đang gửi dở qua %s rồi mới thoát', async (_name, target) => {
    const to = target();
    const body = Buffer.from(JSON.stringify({ password: 'mật khẩu rất dài' }));
    const socket = connect(to, '127.0.0.1');
    let response = '';
    socket.on('data', (chunk) => (response += String(chunk)));
    const closed = new Promise<void>((done) => socket.once('close', () => done()));
    socket.on('error', () => undefined);
    await new Promise((done) => socket.once('connect', done));
    socket.write(
      `POST /api/host/setup HTTP/1.1\r\nHost: localhost:${to}\r\nOrigin: http://localhost:${to}\r\n` +
        `Content-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`,
    );
    socket.write(body.subarray(0, 5));
    await new Promise((done) => setTimeout(done, 200));

    server.kill('SIGTERM');
    // Server ngừng nhận kết nối mới ngay, nhưng request đang dở vẫn được nhận nốt.
    await new Promise((done) => setTimeout(done, 300));
    for (const other of [port, adminPort]) {
      expect(await fetch(`http://127.0.0.1:${other}/api/health`).then(() => 'nhận', () => 'từ chối')).toBe('từ chối');
    }
    socket.write(body.subarray(5));
    await closed;
    expect(response.split('\r\n')[0]).toBe('HTTP/1.1 201 Created');
    expect(await exited).toBe(0);
  });

  it('thoát ngay khi không còn kết nối nào', async () => {
    const start = performance.now();
    server.kill('SIGTERM');
    expect(await exited).toBe(0);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
