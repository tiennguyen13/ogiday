import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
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
export async function removeOrphanImages(db: Db, dataDir: string): Promise<number> {
  const used = new Set(
    [...db.select().from(quizzes).all(), ...db.select().from(games).all()].flatMap((row) =>
      row.questions.flatMap((q) => (q.image ? [`${q.image.id}.webp`] : [])),
    ),
  );
  const files = await readdir(uploadsDir(dataDir)).catch(() => []);
  let removed = 0;
  for (const file of files) {
    const path = join(uploadsDir(dataDir), file);
    if (used.has(file) || Date.now() - (await stat(path)).mtimeMs < ORPHAN_AGE_MS) continue;
    await rm(path);
    removed += 1;
  }
  return removed;
}
