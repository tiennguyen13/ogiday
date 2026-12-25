import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const N = 2 ** 17;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;

/** Số lượt băm đang chạy hoặc đang chờ. Quá số này thì báo bận thay vì dồn thêm. */
const MAX_QUEUED = 3;

export class PasswordBusyError extends Error {}

let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

/**
 * Mỗi lượt băm cần khoảng 128 MB. Chạy lần lượt để nhiều lượt đăng nhập cùng lúc không
 * làm bộ nhớ vọt lên (đo được 700 MB với 5 lượt song song).
 */
function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  if (waiting >= MAX_QUEUED) return Promise.reject(new PasswordBusyError());
  waiting += 1;
  const turn = queue.then(() => scryptKey(password, salt, options));
  queue = turn.catch(() => undefined);
  return turn.finally(() => (waiting -= 1));
}

function scryptKey(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const maxmem = 256 * 1024 * 1024;
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { ...options, maxmem }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
