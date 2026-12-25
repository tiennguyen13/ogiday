import { createHash, randomInt, randomUUID } from 'node:crypto';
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
  /** Câu đã công bố mới nhất đã vào hàng chờ lưu. */
  #queuedRound = -1;
  /** Câu đã công bố nhưng chưa ghi được vào database, theo đúng thứ tự. */
  readonly #unsaved: Round[] = [];
  #savedAny = false;
  readonly #tokens = new Map<string, string>();
  readonly #onTimer: () => void;
  #timer: NodeJS.Timeout | undefined;

  constructor(quiz: Quiz, options: { settings: Partial<GameSettings>; onTimer: () => void }) {
    this.game = new Game(quiz, { now: monotonicNow, settings: options.settings });
    this.#onTimer = options.onTimer;
  }

  join(name: string, token: string): string {
    const hash = sha256(token);
    const existing = this.#tokens.get(hash);
    if (existing) return existing;
    const playerId = randomUUID();
    this.game.addPlayer(playerId, name);
    this.#tokens.set(hash, playerId);
    return playerId;
  }

  playerIdFor(token: string): string | undefined {
    return this.#tokens.get(sha256(token));
  }

  kick(playerId: string): void {
    for (const [hash, id] of this.#tokens) if (id === playerId) this.#tokens.delete(hash);
    this.game.removePlayer(playerId);
  }

  /** Đưa kết quả câu vừa công bố vào hàng chờ lưu, mỗi câu một lần. */
  queueRound(): void {
    const { round } = this.game;
    if (!round || round.index <= this.#queuedRound) return;
    this.#queuedRound = round.index;
    this.#unsaved.push(round);
  }

  /** Chỉ lấy câu khỏi hàng đợi sau khi ghi thành công. */
  saveNextRound(write: (round: Round) => void): void {
    const round = this.#unsaved[0];
    if (!round) return;
    write(round);
    this.#unsaved.shift();
    this.#savedAny = true;
  }

  /** Số câu đã công bố mà chưa lưu được. */
  get unsavedRounds(): number {
    return this.#unsaved.length;
  }

  /** Trận đã có bản ghi trong lịch sử. */
  get hasSavedRounds(): boolean {
    return this.#savedAny;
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
