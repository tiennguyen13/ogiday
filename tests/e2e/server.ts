/**
 * Server cho E2E, chạy với một thư mục dữ liệu riêng và tự xóa khi dừng. Mỗi lượt tạo thư mục
 * mới và chỉ xóa đúng thư mục của mình, nên hai lượt chạy không đụng dữ liệu của nhau.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const port = Number(process.env.PORT ?? '3210');
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  console.error(`PORT không hợp lệ: ${process.env.PORT}`);
  process.exit(1);
}
// mkdtemp tạo thư mục với quyền 0700.
const dataDir = mkdtempSync(join(tmpdir(), 'ogiday-e2e-'));
const cleanUp = () => rmSync(dataDir, { recursive: true, force: true });

const server = spawn(process.execPath, ['src/server/main.ts'], {
  cwd: resolve(import.meta.dirname, '../..'),
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ADMIN_PORT: '', PUBLIC_HOST: '' },
  stdio: 'inherit',
});
server.once('error', (error) => {
  console.error(error);
  cleanUp();
  process.exit(1);
});
server.once('exit', (code) => {
  cleanUp();
  // Không có mã thoát nghĩa là server bị giết bằng tín hiệu (hết bộ nhớ, SIGKILL), không phải tự tắt.
  process.exit(code ?? 1);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.kill(signal));
}
