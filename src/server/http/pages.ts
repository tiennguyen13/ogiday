import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Handler } from 'hono';
import { pageCsp } from './headers.ts';

/** Phải khớp với `html.cspNonce` trong vite.config.ts. */
export const NONCE_PLACEHOLDER = '__CSP_NONCE__';

export function htmlPage(clientDir: string, file: string): Handler {
  const path = join(clientDir, file);
  return async (c) => {
    // Sau khi build lại, lần tải trang tiếp theo phải dùng đúng tên asset mới.
    const template = await readFile(path, 'utf8');
    const nonce = randomBytes(16).toString('base64');
    c.header('Content-Security-Policy', pageCsp(nonce));
    c.header('Cache-Control', 'no-store');
    return c.html(template.replaceAll(NONCE_PLACEHOLDER, nonce));
  };
}
