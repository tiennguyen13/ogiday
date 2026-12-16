import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Handler } from 'hono';
import { pageCsp } from './headers.ts';

/** Phải khớp với `html.cspNonce` trong vite.config.ts. */
export const NONCE_PLACEHOLDER = '__CSP_NONCE__';

export function htmlPage(clientDir: string, file: string): Handler {
  let template: string | undefined;
  return (c) => {
    template ??= readFileSync(join(clientDir, file), 'utf8');
    const nonce = randomBytes(16).toString('base64');
    c.header('Content-Security-Policy', pageCsp(nonce));
    c.header('Cache-Control', 'no-store');
    return c.html(template.replaceAll(NONCE_PLACEHOLDER, nonce));
  };
}
