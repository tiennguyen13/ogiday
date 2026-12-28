import { constants } from 'node:fs';
import { access, chmod, copyFile, cp, link, lstat, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { MIGRATIONS_DIR, openDb } from './db/index.ts';
import * as schema from './db/schema.ts';
import { uploadsDir, validateStoredImage } from './media.ts';
import { quizBody } from './quiz-schema.ts';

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
 * Chỉ chép ảnh được SQLite snapshot tham chiếu. Báo lỗi nếu ảnh biến mất giữa lúc sao lưu.
 */
export function backup(dataDir: string, parent: string, name = backupName()): Promise<string> {
  return snapshot(dataDir, parent, name, 'backup');
}

async function snapshot(dataDir: string, parent: string, name: string, mode: 'backup' | 'before-restore'): Promise<string> {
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
    let images: Map<string, string> | undefined;
    try {
      // Một file duy nhất, và không mang theo phiên đăng nhập đang mở.
      copy.pragma('journal_mode = DELETE');
      copy.exec('DELETE FROM host_sessions');
      if (mode === 'backup') images = referencedImages(copy);
    } finally {
      copy.close();
    }
    await chmod(join(target, DB_FILE), 0o600);
    if (!images) {
      // Khi khôi phục, giữ ảnh còn lại của máy đích, kể cả khi một số ảnh được nhắc tới đã mất.
      const uploads = uploadsDir(dataDir);
      const info = await lstat(uploads).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (info) await cp(uploads, uploadsDir(target), { recursive: true });
      return target;
    }
    if (images.size) await mkdir(uploadsDir(target));
    for (const [image, record] of images) {
      const path = join(uploadsDir(dataDir), image);
      try {
        const info = await lstat(path);
        if (!info.isFile() || !info.size) throw new Error('Ảnh không phải file hoặc rỗng');
        await copyFile(path, join(uploadsDir(target), image));
      } catch (error) {
        throw new BackupError(`Không sao lưu được ảnh ${image} của ${record}.`, { cause: error });
      }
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
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  // Cùng filesystem với database đích để có thể thay file bằng một lần đổi tên.
  const staging = await mkdtemp(join(dataDir, '.restore-'));
  try {
    const images = await stageBackup(source, staging);
    const pendingImages = await newImages(images, staging, dataDir);
    const current = join(dataDir, DB_FILE);
    let saved: string | null = null;
    if (await exists(current)) {
      closeJournal(current);
      saved = await snapshot(dataDir, parent, `${backupName()}-truoc-khi-khoi-phuc`, 'before-restore');
    }
    await installBackup(staging, dataDir, pendingImages);
    return saved;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** ID ảnh bất biến. Chỉ dùng lại ảnh cùng nội dung và kiểm tra hết trước khi ghi. */
async function newImages(images: string[], staging: string, dataDir: string): Promise<string[]> {
  const pending: string[] = [];
  for (const image of images) {
    const target = join(uploadsDir(dataDir), image);
    const stat = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!stat) {
      pending.push(image);
      continue;
    }
    if (!stat.isFile()) throw new BackupError(`Đường dẫn ảnh đích không phải tệp: ${target}.`);
    const staged = await readFile(join(uploadsDir(staging), image));
    if (stat.size !== staged.length || !(await readFile(target)).equals(staged)) {
      throw new BackupError(`Ảnh ${image} đã tồn tại với nội dung khác tại ${target}.`);
    }
  }
  return pending;
}

async function installBackup(staging: string, dataDir: string, images: string[]): Promise<void> {
  try {
    if (images.length) await mkdir(uploadsDir(dataDir), { recursive: true });
    for (const image of images) {
      const target = join(uploadsDir(dataDir), image);
      // link() thất bại nếu đường dẫn vừa xuất hiện sau bước kiểm tra.
      await link(join(uploadsDir(staging), image), target);
    }
    await rename(join(staging, DB_FILE), join(dataDir, DB_FILE));
  } catch (error) {
    // Ảnh được thêm bằng ID mới, có thể được một lần restore khác dùng lại. Để chúng cho bộ dọn ảnh.
    throw new BackupError('Không thể thay dữ liệu. Hãy kiểm tra quyền ghi và đường dẫn đích.', { cause: error });
  }
}

async function stageBackup(sourceDir: string, staging: string): Promise<string[]> {
  const file = join(sourceDir, DB_FILE);
  const stagedFile = join(staging, DB_FILE);
  try {
    const source = new Database(file, { readonly: true, fileMustExist: true });
    try {
      await source.backup(stagedFile);
    } finally {
      source.close();
    }
    const staged = new Database(stagedFile, { fileMustExist: true });
    try {
      if (staged.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('integrity_check');
      const applied = staged.prepare('SELECT created_at FROM __drizzle_migrations ORDER BY created_at')
        .all() as { created_at: number }[];
      const known = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR });
      // Drizzle nhận diện phiên bản theo thời điểm migration; hash file SQL có thể đổi do CRLF.
      if (!applied.length || applied.some((migration, i) => migration.created_at !== known[i]?.folderMillis)) {
        throw new Error('Phiên bản database không tương thích');
      }
    } finally {
      staged.close();
    }
    const db = openDb(staging);
    let images: Map<string, string>;
    try {
      // Kiểm tra bảng và cột. Nội dung câu hỏi được đọc riêng để báo đúng bản ghi lỗi.
      for (const table of Object.values(schema)) db.select().from(table).limit(0).all();
      const violations = db.$client.pragma('foreign_key_check');
      if (!Array.isArray(violations) || violations.length) throw new Error('foreign_key_check');
      images = referencedImages(db.$client);
      db.delete(schema.hostSessions).run();
    } finally {
      db.close();
    }
    closeJournal(stagedFile);
    await chmod(stagedFile, 0o600);
    if (images.size) await mkdir(uploadsDir(staging));
    for (const [image, record] of images) {
      const path = join(uploadsDir(sourceDir), image);
      try {
        const stat = await lstat(path);
        if (!stat.isFile() || stat.size === 0) throw new Error('Ảnh không phải file hoặc rỗng');
        const stagedImage = join(uploadsDir(staging), image);
        await copyFile(path, stagedImage);
        await validateStoredImage(stagedImage);
      } catch (error) {
        throw new BackupError(`Không đọc được ảnh ${image} được tham chiếu bởi ${record}.`, { cause: error });
      }
    }
    return [...images.keys()];
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(`${file} không phải bản sao lưu hợp lệ hoặc không tương thích.`, { cause: error });
  }
}

function referencedImages(db: Database.Database): Map<string, string> {
  const images = new Map<string, string>();
  for (const table of ['quizzes', 'games']) {
    const rows = db.prepare(`SELECT id, title, questions FROM ${table}`).iterate() as Iterable<{
      id: string; title: string; questions: string;
    }>;
    for (const row of rows) {
      const record = `${table}/${row.id}`;
      let questions: unknown;
      try {
        questions = JSON.parse(row.questions);
      } catch (error) {
        throw new BackupError(`JSON câu hỏi bị lỗi ở ${record}.`, { cause: error });
      }
      const quiz = quizBody.safeParse({ title: row.title, questions });
      if (!quiz.success) {
        throw new BackupError(`Dữ liệu câu hỏi không hợp lệ ở ${record}.`, { cause: quiz.error });
      }
      for (const { image } of quiz.data.questions) {
        if (image) images.set(`${image.id}.webp`, record);
      }
    }
  }
  return images;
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
