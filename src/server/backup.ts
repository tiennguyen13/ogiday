import { constants } from 'node:fs';
import { access, chmod, copyFile, cp, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { uploadsDir } from './media.ts';

const DB_FILE = 'quiz.sqlite';

export class BackupError extends Error {}

const exists = (path: string) =>
  access(path, constants.R_OK).then(
    () => true,
    () => false,
  );

/** Tên thư mục theo giờ của máy, dạng `2026-12-31-094500`. */
export function backupName(date = new Date()): string {
  return date.toLocaleString('sv').replace(' ', '-').replaceAll(':', '');
}

/**
 * Sao lưu vào một thư mục mới. Chạy được khi server đang mở: SQLite tự chụp một bản nhất quán.
 * Chép database trước, vì ảnh chỉ được thêm lúc server chạy, nên mọi ảnh nó nhắc tới đều có.
 */
export async function backup(dataDir: string, parent: string, name = backupName()): Promise<string> {
  const source = join(dataDir, DB_FILE);
  if (!(await exists(source))) throw new BackupError(`Chưa có dữ liệu trong ${dataDir}.`);
  const target = join(parent, name);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  await mkdir(target, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'EEXIST' ? new BackupError(`Đã có bản sao lưu ${target}.`) : error;
  });
  try {
    const db = new Database(source, { readonly: true });
    try {
      await db.backup(join(target, DB_FILE));
    } finally {
      db.close();
    }
    const copy = new Database(join(target, DB_FILE));
    try {
      // Một file duy nhất, và không mang theo phiên đăng nhập đang mở.
      copy.pragma('journal_mode = DELETE');
      copy.exec('DELETE FROM host_sessions');
    } finally {
      copy.close();
    }
    await chmod(join(target, DB_FILE), 0o600);
    if (await exists(uploadsDir(dataDir))) {
      await cp(uploadsDir(dataDir), uploadsDir(target), { recursive: true });
    }
  } catch (error) {
    // Không để lại bản dở dang trông như bản tốt.
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return target;
}

/**
 * Thay dữ liệu hiện tại bằng một bản sao lưu. Server phải tắt. Dữ liệu cũ được sao lưu trước;
 * trả về nơi cất nó, hoặc null nếu chưa có gì.
 */
export async function restore(source: string, dataDir: string, parent: string): Promise<string | null> {
  checkBackup(join(source, DB_FILE));
  const current = join(dataDir, DB_FILE);
  let saved: string | null = null;
  if (await exists(current)) {
    closeJournal(current);
    saved = await backup(dataDir, parent, `${backupName()}-truoc-khi-khoi-phuc`);
  }
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  // Ảnh chép thêm vào, không xóa gì: tên là số ngẫu nhiên, và ảnh thừa tự được dọn khi khởi động.
  if (await exists(uploadsDir(source))) {
    await cp(uploadsDir(source), uploadsDir(dataDir), { recursive: true });
  }
  // Đổi tên là một bước duy nhất, nên mất điện giữa chừng vẫn còn nguyên bản cũ hoặc bản mới.
  const temporary = `${current}.restoring`;
  await copyFile(join(source, DB_FILE), temporary);
  await chmod(temporary, 0o600);
  await rename(temporary, current);
  return saved;
}

function checkBackup(file: string): void {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const ok = db.pragma('integrity_check', { simple: true }) === 'ok';
    db.prepare('SELECT 1 FROM quizzes, games LIMIT 1').get();
    if (!ok) throw new Error('integrity_check');
  } catch {
    throw new BackupError(`${file} không phải bản sao lưu hợp lệ.`);
  } finally {
    db?.close();
  }
}

/**
 * Rời chế độ WAL cần độc quyền file, nên bước này vừa phát hiện server còn chạy, vừa gộp và xóa
 * file `-wal`. Nếu để sót, SQLite có thể áp nó lên database vừa khôi phục.
 */
function closeJournal(file: string): void {
  const db = new Database(file, { timeout: 500 });
  try {
    db.pragma('journal_mode = DELETE');
  } catch (error) {
    if ((error as { code?: string }).code?.startsWith('SQLITE_BUSY')) {
      throw new BackupError('Dữ liệu đang được dùng. Hãy tắt server rồi chạy lại.');
    }
    throw error;
  } finally {
    db.close();
  }
}
