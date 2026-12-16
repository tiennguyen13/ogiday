/** Đếm số lần thử theo khóa trong một khoảng thời gian cố định. */
export class RateLimiter {
  readonly #hits = new Map<string, { count: number; resetAt: number }>();
  readonly #max: number;
  readonly #windowMs: number;
  readonly #now: () => number;

  constructor(max: number, windowMs: number, now: () => number = Date.now) {
    this.#max = max;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Ghi nhận một lần thử. Trả về số giây phải chờ, hoặc 0 nếu được phép. */
  hit(key: string): number {
    const now = this.#now();
    for (const [k, v] of this.#hits) if (v.resetAt <= now) this.#hits.delete(k);
    const wait = this.blockedFor(key);
    if (wait > 0) return wait;
    const entry = this.#hits.get(key) ?? { count: 0, resetAt: now + this.#windowMs };
    entry.count += 1;
    this.#hits.set(key, entry);
    return 0;
  }

  /** Số giây còn bị chặn, không ghi nhận thêm lần thử. */
  blockedFor(key: string): number {
    const entry = this.#hits.get(key);
    const remaining = entry ? entry.resetAt - this.#now() : 0;
    return entry && entry.count >= this.#max && remaining > 0 ? Math.ceil(remaining / 1000) : 0;
  }

  clear(key: string): void {
    this.#hits.delete(key);
  }
}
