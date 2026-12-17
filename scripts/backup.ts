import { resolve } from 'node:path';
import { backup, BackupError } from '../src/server/backup.ts';
import { loadConfig } from '../src/server/config.ts';

const { dataDir, backupDir } = loadConfig();
try {
  console.log(`Đã sao lưu vào ${await backup(dataDir, resolve(process.argv[2] ?? backupDir))}`);
} catch (error) {
  if (!(error instanceof BackupError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
