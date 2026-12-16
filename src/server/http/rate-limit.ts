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
    const entry = this.#hits.get(key) ?? { count: 0, resetAt: now + this.#windowMs };
    this.#hits.set(key, entry);
    if (entry.count >= this.#max) return Math.ceil((entry.resetAt - now) / 1000);
    entry.count += 1;
    return 0;
  }

  clear(key: string): void {
    this.#hits.delete(key);
  }
}
