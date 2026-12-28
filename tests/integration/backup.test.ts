import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { backup, backupName, restore } from '../../src/server/backup.ts';
import { MIGRATIONS_DIR, openDb } from '../../src/server/db/index.ts';
import { createQuiz, deleteQuiz, listQuizzes } from '../../src/server/db/quizzes.ts';
import { hostCredentials, hostSessions } from '../../src/server/db/schema.ts';
import { newQuestion } from '../../src/shared/quiz.ts';

const IMAGE = 'a'.repeat(24) + '.webp';
const SECOND_IMAGE = 'b'.repeat(24) + '.webp';
let webp: Buffer;
let dataDir: string;
let backups: string;
let root: string;

const pixel = (background: string) => sharp({ create: { width: 2, height: 2, channels: 3, background } }).webp().toBuffer();
const withImage = (filename: string) => ({ ...newQuestion(), image: { id: filename.slice(0, -5), alt: 'Ảnh' } });

beforeAll(async () => { webp = await pixel('green'); });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'quiz-backup-'));
  dataDir = join(root, 'data');
  backups = join(root, 'backups');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function seed() {
  const db = openDb(dataDir);
  db.insert(hostCredentials).values({ id: 1, passwordHash: 'x', createdAt: new Date() }).run();
  db.insert(hostSessions).values({ tokenHash: 't', expiresAt: new Date(Date.now() + 1e6) }).run();
  mkdirSync(join(dataDir, 'uploads'));
  writeFileSync(join(dataDir, 'uploads', IMAGE), webp);
  return { db, quiz: createQuiz(db, { title: 'Bản gốc', questions: [withImage(IMAGE)] }) };
}

const titles = () => {
  const db = openDb(dataDir);
  const list = listQuizzes(db).map((q) => q.title);
  db.close();
  return list;
};

it('sao lưu khi server đang mở, rồi khôi phục và giữ lại dữ liệu trước đó', async () => {
  const { db, quiz } = seed();
  writeFileSync(join(dataDir, 'uploads', SECOND_IMAGE), webp);
  const saved = await backup(dataDir, backups);
  // Dữ liệu còn nằm trong file -wal vẫn phải có trong bản sao lưu.
  expect(readdirSync(saved).sort()).toEqual(['quiz.sqlite', 'uploads']);
  expect(readFileSync(join(saved, 'uploads', IMAGE))).toEqual(webp);
  expect(readdirSync(join(saved, 'uploads'))).toEqual([IMAGE]);
  deleteQuiz(db, quiz.id);
  createQuiz(db, { title: 'Sửa sau', questions: [] });
  db.close();

  const previous = await restore(saved, dataDir, backups);
  expect(titles()).toEqual(['Bản gốc']);
  expect(existsSync(join(dataDir, 'uploads', IMAGE))).toBe(true);

  await restore(previous ?? '', dataDir, `${backups}-2`);
  expect(titles()).toEqual(['Sửa sau']);
});

it('khôi phục được vào máy mới, giữ mật khẩu nhưng không mang theo phiên đăng nhập', async () => {
  const { db } = seed();
  const saved = await backup(dataDir, backups);
  db.close();
  dataDir += '-moi';
  expect(await restore(saved, dataDir, backups)).toBeNull();
  const copy = openDb(dataDir);
  expect(copy.select().from(hostCredentials).all()).toHaveLength(1);
  expect(copy.select().from(hostSessions).all()).toEqual([]);
  copy.close();
});

it('khôi phục ảnh bị mất ở máy đích và giữ hiện trạng trước khi thay', async () => {
  const { db, quiz } = seed();
  const saved = await backup(dataDir, backups);
  deleteQuiz(db, quiz.id);
  createQuiz(db, { title: 'Bản trên máy đích', questions: [withImage(IMAGE)] });
  db.close();

  rmSync(join(dataDir, 'uploads', IMAGE));
  writeFileSync(join(dataDir, 'uploads', SECOND_IMAGE), webp);
  await expect(backup(dataDir, backups, 'thieu-anh')).rejects.toThrow(IMAGE);
  const previous = await restore(saved, dataDir, backups);
  expect(titles()).toEqual(['Bản gốc']);
  expect(readFileSync(join(dataDir, 'uploads', IMAGE))).toEqual(webp);
  if (!previous) throw new Error('Thiếu bản lưu hiện trạng');
  expect(readdirSync(join(previous, 'uploads'))).toEqual([SECOND_IMAGE]);
  const priorDb = new Database(join(previous, 'quiz.sqlite'), { readonly: true, fileMustExist: true });
  try {
    expect(priorDb.prepare('SELECT title FROM quizzes').pluck().all()).toEqual(['Bản trên máy đích']);
  } finally {
    priorDb.close();
  }
});

it('chỉ chủ máy đọc được bản sao lưu', async () => {
  const { db } = seed();
  db.close();
  chmodSync(join(dataDir, 'quiz.sqlite'), 0o644);
  const saved = await backup(dataDir, backups);
  expect(statSync(saved).mode & 0o077).toBe(0);
  expect(statSync(join(saved, 'quiz.sqlite')).mode & 0o077).toBe(0);
});

it('từ chối khôi phục khi server còn chạy hoặc bản sao lưu hỏng, và không đụng tới dữ liệu', async () => {
  const { db } = seed();
  const saved = await backup(dataDir, backups);
  createQuiz(db, { title: 'Mới', questions: [] });
  await expect(restore(saved, dataDir, backups)).rejects.toThrow('Hãy tắt server');
  db.close();

  writeFileSync(join(saved, 'quiz.sqlite'), 'không phải database');
  await expect(restore(saved, dataDir, backups)).rejects.toThrow('không phải bản sao lưu');
  await expect(restore(join(backups, 'la'), dataDir, backups)).rejects.toThrow('không phải bản sao lưu');
  expect(titles().sort()).toEqual(['Bản gốc', 'Mới']);
});

it('từ chối SQLite nguyên vẹn nhưng thiếu cột, kể cả khi có đủ lịch sử migration', async () => {
  const { db } = seed();
  const saved = await backup(dataDir, backups);
  db.close();
  const invalid = new Database(join(saved, 'quiz.sqlite'));
  invalid.exec('ALTER TABLE games DROP COLUMN ended_at');
  invalid.close();

  await expect(restore(saved, dataDir, backups)).rejects.toThrow('không phải bản sao lưu hợp lệ');
  expect(titles()).toEqual(['Bản gốc']);
  expect(readdirSync(backups)).toEqual([basename(saved)]);
  expect(readdirSync(dataDir).some((file) => file.startsWith('.restore-'))).toBe(false);
});

it.each(['{invalid', '{"questions":[]}'])('từ chối dữ liệu câu hỏi lỗi ở bản ghi sau: %s', async (questions) => {
  const { db } = seed();
  const second = createQuiz(db, { title: 'Bộ thứ hai', questions: [] });
  const saved = await backup(dataDir, backups);
  db.close();
  const invalid = new Database(join(saved, 'quiz.sqlite'));
  invalid.prepare('UPDATE quizzes SET questions = ? WHERE id = ?').run(questions, second.id);
  invalid.close();

  await expect(restore(saved, dataDir, backups)).rejects.toThrow(`quizzes/${second.id}`);
  expect(titles().sort()).toEqual(['Bộ thứ hai', 'Bản gốc'].sort());
  expect(readdirSync(backups)).toEqual([basename(saved)]);
});

it('từ chối bản sao lưu thiếu ảnh được câu hỏi tham chiếu, dù máy đích có ảnh đó', async () => {
  const { db, quiz } = seed();
  const saved = await backup(dataDir, backups);
  db.close();
  rmSync(join(saved, 'uploads', IMAGE));

  await expect(restore(saved, dataDir, backups)).rejects.toThrow(`ảnh ${IMAGE} được tham chiếu bởi quizzes/${quiz.id}`);
  expect(titles()).toEqual(['Bản gốc']);
  expect(readFileSync(join(dataDir, 'uploads', IMAGE))).toEqual(webp);
});

it.each(['sai định dạng', 'bị cắt ngắn'])('từ chối ảnh WebP %s', async (problem) => {
  const { db, quiz } = seed();
  const saved = await backup(dataDir, backups);
  db.close();
  writeFileSync(join(saved, 'uploads', IMAGE), problem === 'sai định dạng' ? 'ảnh' : webp.subarray(0, -4));

  await expect(restore(saved, dataDir, backups)).rejects.toThrow(`ảnh ${IMAGE} được tham chiếu bởi quizzes/${quiz.id}`);
  expect(readdirSync(backups)).toEqual([basename(saved)]);
  expect(readFileSync(join(dataDir, 'uploads', IMAGE))).toEqual(webp);
});

it.each(['trùng ID khác nội dung', 'đường dẫn là thư mục'])('giữ database và ảnh cũ khi ảnh đích %s', async (problem) => {
  const { db } = seed();
  writeFileSync(join(dataDir, 'uploads', SECOND_IMAGE), webp);
  createQuiz(db, { title: 'Bộ thứ hai', questions: [withImage(SECOND_IMAGE)] });
  const saved = await backup(dataDir, backups);
  createQuiz(db, { title: 'Chỉ có trên máy đích', questions: [] });
  db.close();

  rmSync(join(dataDir, 'uploads', IMAGE));
  const blocked = join(dataDir, 'uploads', SECOND_IMAGE);
  if (problem === 'trùng ID khác nội dung') writeFileSync(blocked, await pixel('red'));
  else {
    rmSync(blocked);
    mkdirSync(blocked);
  }

  await expect(restore(saved, dataDir, backups)).rejects.toThrow(SECOND_IMAGE);
  expect(titles()).toContain('Chỉ có trên máy đích');
  expect(existsSync(join(dataDir, 'uploads', IMAGE))).toBe(false);
  expect(readdirSync(backups)).toEqual([basename(saved)]);
});

it('chạy migration trên bản staging và giữ nguyên bản sao lưu cũ', async () => {
  const [first] = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR });
  if (!first) throw new Error('Thiếu migration đầu tiên');
  const source = join(root, 'old');
  mkdirSync(source);
  const file = join(source, 'quiz.sqlite');
  const old = new Database(file);
  for (const statement of first.sql) old.exec(statement);
  old.exec('CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)');
  old.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)').run(first.hash, first.folderMillis);
  old.close();
  const original = readFileSync(file);

  await expect(restore(source, dataDir, backups)).resolves.toBeNull();
  expect(titles()).toEqual([]);
  expect(readFileSync(file)).toEqual(original);
});

it('báo rõ khi chưa có dữ liệu hoặc trùng tên', async () => {
  await expect(backup(dataDir, backups)).rejects.toThrow('Chưa có dữ liệu');
  const { db } = seed();
  await backup(dataDir, backups, 'ten');
  await expect(backup(dataDir, backups, 'ten')).rejects.toThrow('Đã có bản sao lưu');
  expect(existsSync(join(backups, 'ten', 'quiz.sqlite'))).toBe(true);
  db.close();
  expect(backupName(new Date(2026, 11, 31, 9, 45, 0))).toBe('2026-12-31-094500');
});
