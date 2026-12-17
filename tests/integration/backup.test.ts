import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { backup, backupName, restore } from '../../src/server/backup.ts';
import { openDb } from '../../src/server/db/index.ts';
import { createQuiz, deleteQuiz, listQuizzes } from '../../src/server/db/quizzes.ts';
import { hostCredentials, hostSessions } from '../../src/server/db/schema.ts';

const IMAGE = 'a'.repeat(24) + '.webp';
let dataDir: string;
let backups: string;

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'quiz-backup-'));
  dataDir = join(root, 'data');
  backups = join(root, 'backups');
});

function seed() {
  const db = openDb(dataDir);
  db.insert(hostCredentials).values({ id: 1, passwordHash: 'x', createdAt: new Date() }).run();
  db.insert(hostSessions).values({ tokenHash: 't', expiresAt: new Date(Date.now() + 1e6) }).run();
  mkdirSync(join(dataDir, 'uploads'));
  writeFileSync(join(dataDir, 'uploads', IMAGE), 'ảnh');
  return { db, quiz: createQuiz(db, { title: 'Bản gốc', questions: [] }) };
}

const titles = () => {
  const db = openDb(dataDir);
  const list = listQuizzes(db).map((q) => q.title);
  db.close();
  return list;
};

it('sao lưu khi server đang mở, rồi khôi phục và giữ lại dữ liệu trước đó', async () => {
  const { db, quiz } = seed();
  const saved = await backup(dataDir, backups);
  // Dữ liệu còn nằm trong file -wal vẫn phải có trong bản sao lưu.
  expect(readdirSync(saved).sort()).toEqual(['quiz.sqlite', 'uploads']);
  expect(readFileSync(join(saved, 'uploads', IMAGE), 'utf8')).toBe('ảnh');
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

it('báo rõ khi chưa có dữ liệu hoặc trùng tên', async () => {
  await expect(backup(dataDir, backups)).rejects.toThrow('Chưa có dữ liệu');
  const { db } = seed();
  await backup(dataDir, backups, 'ten');
  await expect(backup(dataDir, backups, 'ten')).rejects.toThrow('Đã có bản sao lưu');
  expect(existsSync(join(backups, 'ten', 'quiz.sqlite'))).toBe(true);
  db.close();
  expect(backupName(new Date(2026, 11, 31, 9, 45, 0))).toBe('2026-12-31-094500');
});
