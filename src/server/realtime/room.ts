import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PIN_LENGTH, type GameSettings, type Quiz } from '../../shared/game.ts';
import { Game, type Round } from '../game/game.ts';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Đồng hồ không bị nhảy khi hệ điều hành chỉnh giờ giữa trận. */
export const monotonicNow = () => performance.timeOrigin + performance.now();

/** Một phòng đang mở: trận đấu, PIN, token của người chơi và timer. */
export class Room {
  readonly pin = String(randomInt(10 ** PIN_LENGTH)).padStart(PIN_LENGTH, '0');
  readonly id = randomUUID();
  readonly game: Game;
  startedAt: Date | null = null;
  #savedRound = -1;
  readonly #tokens = new Map<string, string>();
  readonly #onTimer: () => void;
  #timer: NodeJS.Timeout | undefined;

  constructor(quiz: Quiz, options: { settings: Partial<GameSettings>; onTimer: () => void }) {
    this.game = new Game(quiz, { now: monotonicNow, settings: options.settings });
    this.#onTimer = options.onTimer;
  }

  join(name: string): { playerId: string; token: string } {
    const playerId = randomUUID();
    this.game.addPlayer(playerId, name);
    const token = randomBytes(32).toString('base64url');
    this.#tokens.set(sha256(token), playerId);
    return { playerId, token };
  }

  playerIdFor(token: string): string | undefined {
    return this.#tokens.get(sha256(token));
  }

  kick(playerId: string): void {
    for (const [hash, id] of this.#tokens) if (id === playerId) this.#tokens.delete(hash);
    this.game.removePlayer(playerId);
  }

  /** Trả về kết quả câu vừa công bố nếu chưa được lấy, để mỗi câu chỉ lưu một lần. */
  takeRound(): Round | null {
    const { round } = this.game;
    if (!round || round.index <= this.#savedRound) return null;
    this.#savedRound = round.index;
    return round;
  }

  get hasSavedRounds(): boolean {
    return this.#savedRound >= 0;
  }

  /** Gọi sau mỗi thay đổi để timer luôn khớp với giai đoạn hiện tại. */
  schedule(): void {
    clearTimeout(this.#timer);
    const at = this.game.timerAt;
    if (at === null) return;
    this.#timer = setTimeout(() => {
      this.game.tick();
      this.#onTimer();
    }, Math.max(0, at - monotonicNow()));
  }

  close(): void {
    clearTimeout(this.#timer);
  }
}
