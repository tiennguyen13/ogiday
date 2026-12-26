import { lstatSync, unlinkSync } from 'node:fs';
import { lstat, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { Question } from '../shared/game.ts';
import { newId } from '../shared/quiz.ts';
import type { Db } from './db/index.ts';
import { games, quizzes } from './db/schema.ts';

const MAX_SIDE = 1600;
const MAX_PIXELS = 50_000_000;
const FORMATS = new Set(['jpeg', 'png', 'webp']);
const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

export const MEDIA_ID = /^[0-9a-f]{24}$/;
export const uploadsDir = (dataDir: string) => join(dataDir, 'uploads');

export class ImageError extends Error {}

/** Trả về số thứ tự câu có ảnh không còn dùng được. */
export function missingImage(dataDir: string, questions: Question[]): number | undefined {
  const checked = new Set<string>();
  for (const [index, { image }] of questions.entries()) {
    if (!image || checked.has(image.id)) continue;
    if (!MEDIA_ID.test(image.id)) return index + 1;
    const info = lstatSync(join(uploadsDir(dataDir), `${image.id}.webp`), { throwIfNoEntry: false });
    if (!info?.isFile() || info.size === 0) return index + 1;
    checked.add(image.id);
  }
}

/** Đọc cả pixel để phát hiện dữ liệu hỏng sau phần header. */
export async function validateStoredImage(path: string): Promise<void> {
  const image = sharp(path, { limitInputPixels: MAX_SIDE ** 2, failOn: 'warning' });
  const { format, width, height, pages } = await image.metadata();
  if (format !== 'webp' || width > MAX_SIDE || height > MAX_SIDE || (pages ?? 1) !== 1) {
    throw new ImageError('Ảnh lưu trữ không đúng định dạng WebP.');
  }
  await image.raw().toBuffer();
}

/**
 * Giải mã rồi mã hóa lại sang WebP. File gốc không bao giờ được lưu hay phục vụ, nên mã độc
 * và metadata (như vị trí chụp) đều bị bỏ.
 */
export async function saveImage(dataDir: string, bytes: Uint8Array): Promise<string> {
  let output: Buffer;
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS });
    const { format } = await image.metadata();
    if (!format || !FORMATS.has(format)) throw new Error(`Định dạng ${format}`);
    output = await image
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new ImageError('Không đọc được ảnh. Hãy dùng file JPG, PNG hoặc WebP.');
  }
  const id = newId();
  await mkdir(uploadsDir(dataDir), { recursive: true });
  await writeFile(join(uploadsDir(dataDir), `${id}.webp`), output);
  return id;
}

/** Xóa ảnh không còn bộ câu hỏi hay trận nào dùng. Chừa ảnh mới, vì có thể đang soạn dở. */
export async function removeOrphanImages(db: Db, dataDir: string, canClean = () => true): Promise<number> {
  const dir = uploadsDir(dataDir);
  const files = await readdir(dir, { withFileTypes: true });
  const cutoff = Date.now() - ORPHAN_AGE_MS;
  const candidates: string[] = [];
  for (const file of files) {
    if (!file.isFile() || !/^[0-9a-f]{24}\.webp$/.test(file.name)) continue;
    const info = await lstat(join(dir, file.name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (info?.isFile() && info.mtimeMs <= cutoff) candidates.push(file.name);
  }
  if (!candidates.length || !canClean()) return 0;
  // Kiểm tra tham chiếu và xóa cùng lượt với các lần lưu quiz đồng bộ.
  const used = new Set(
    [...db.select().from(quizzes).all(), ...db.select().from(games).all()].flatMap((row) =>
      row.questions.flatMap((q) => (q.image ? [`${q.image.id}.webp`] : [])),
    ),
  );
  let removed = 0;
  for (const file of candidates) {
    if (used.has(file)) continue;
    try {
      unlinkSync(join(dir, file));
      removed += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return removed;
}
