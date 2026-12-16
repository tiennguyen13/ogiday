import { resolve } from 'node:path';

export type Config = {
  port: number;
  dataDir: string;
  clientDir: string;
  /** Cho phép mở trang host từ máy khác trong LAN. Mật khẩu khi đó đi qua HTTP. */
  allowLanHost: boolean;
  /** Tên máy bổ sung được phép xuất hiện trong header Host. */
  extraHosts: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT không hợp lệ: ${env.PORT}`);
  }
  const root = resolve(import.meta.dirname, '../..');
  return {
    port,
    dataDir: resolve(root, env.DATA_DIR ?? 'data'),
    clientDir: resolve(root, 'dist/client'),
    allowLanHost: env.ALLOW_LAN_HOST === '1',
    extraHosts: (env.EXTRA_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  };
}
