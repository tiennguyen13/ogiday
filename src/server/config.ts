import { resolve } from 'node:path';

export type Config = {
  port: number;
  dataDir: string;
  backupDir: string;
  clientDir: string;
  /** Cho phép mở trang host từ máy khác trong LAN. Mật khẩu khi đó đi qua HTTP. */
  allowLanHost: boolean;
  /** Tên máy bổ sung được phép xuất hiện trong header Host. */
  extraHosts: string[];
  /**
   * Cổng riêng cho trang host, dùng khi chạy trong Docker. Ở đó mọi kết nối đều mang địa chỉ
   * NAT nên không nhận ra máy host được. Cổng này phải chỉ được publish ra 127.0.0.1.
   */
  adminPort: number | null;
  /** Địa chỉ ghi vào mã QR thay cho IP tự dò. Rỗng nghĩa là tự dò. */
  publicHosts: string[];
};

function readPort(name: string, value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} không hợp lệ: ${value}`);
  }
  return port;
}

const readList = (value = '') =>
  value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = readPort('PORT', env.PORT ?? '3000');
  const adminPort = env.ADMIN_PORT ? readPort('ADMIN_PORT', env.ADMIN_PORT) : null;
  if (adminPort === port) throw new Error('ADMIN_PORT phải khác PORT.');
  const publicHosts = readList(env.PUBLIC_HOST);
  const root = resolve(import.meta.dirname, '../..');
  return {
    port,
    dataDir: resolve(root, env.DATA_DIR ?? 'data'),
    backupDir: resolve(root, env.BACKUP_DIR ?? 'backups'),
    clientDir: resolve(root, 'dist/client'),
    allowLanHost: env.ALLOW_LAN_HOST === '1',
    extraHosts: [...readList(env.EXTRA_HOSTS), ...publicHosts],
    adminPort,
    publicHosts,
  };
}
