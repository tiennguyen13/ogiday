import { resolve } from 'node:path';
import { BackupError, restore } from '../src/server/backup.ts';
import { loadConfig } from '../src/server/config.ts';

const source = process.argv[2];
const { dataDir, backupDir } = loadConfig();
try {
  if (!source) throw new BackupError('Cách dùng: pnpm restore backups/<tên bản sao lưu>');
  const saved = await restore(resolve(source), dataDir, backupDir);
  if (saved) console.log(`Dữ liệu trước đó được giữ ở ${saved}`);
  console.log('Đã khôi phục. Mở lại server để dùng, và đăng nhập bằng mật khẩu lúc sao lưu.');
} catch (error) {
  if (!(error instanceof BackupError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
