import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  type GameSettings,
  type HostView,
  type Phase,
  type PlayerView,
  type PodiumPlace,
  type PublicQuestion,
  type Question,
  type Quiz,
  type RankedPlayer,
} from '../../shared/game.ts';
import { pointsFor } from './scoring.ts';

/** Nhận đáp án trễ một chút để bù thời gian truyền qua Wi-Fi. Không cộng thêm điểm. */
export const GRACE_MS = 300;

type Player = {
  id: string;
  name: string;
  connected: boolean;
  score: number;
  /** Tổng thời gian của các câu đúng, dùng khi đồng điểm. */
  correctMs: number;
  /** Đáp án của câu hiện tại. Chỉ được chấm khi sang `reveal`. */
  answer: { optionId: string; ms: number } | null;
  result: { correct: boolean; points: number } | null;
  previousRank: number | null;
};

/** Kết quả của câu vừa công bố, để lưu lại. */
export type Round = {
  index: number;
  players: {
    id: string;
    name: string;
    score: number;
    correctMs: number;
    optionId: string | null;
    correct: boolean;
    points: number;
    ms: number;
  }[];
};

export class GameError extends Error {}

type Options = {
  now: () => number;
  settings?: Partial<GameSettings> | undefined;
  /** Trả về số trong [0, 1). Thay được để test việc trộn. */
  random?: () => number;
};

/**
 * Luật chơi của một trận. Không biết gì về mạng, timer hay database: bên ngoài gọi
 * `tick()` khi tới `timerAt`, và đọc `hostView()` / `playerView()` để gửi đi.
 */
export class Game {
  #phase: Phase = 'lobby';
  #step = 0;
  #index = -1;
  #locked = false;
  #startedAt = 0;
  #endsAt: number | null = null;
  #durationMs: number | null = null;
  #hostConnected = true;
  #settings: GameSettings;
  /** Câu hỏi sau khi áp dụng cài đặt, chốt lúc bắt đầu trận. */
  #questions: Question[];
  readonly #players = new Map<string, Player>();
  readonly #quiz: Quiz;
  readonly #now: () => number;
  readonly #random: () => number;

  constructor(quiz: Quiz, { now, settings, random = Math.random }: Options) {
    if (quiz.questions.length === 0) throw new GameError('Bộ câu hỏi chưa có câu nào.');
    this.#quiz = quiz;
    this.#now = now;
    this.#random = random;
    this.#questions = quiz.questions;
    this.#settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  get phase(): Phase {
    return this.#phase;
  }

  get step(): number {
    return this.#step;
  }

  /** Thời điểm cần gọi `tick()`, hoặc null nếu đang chờ host. */
  get timerAt(): number | null {
    if (this.#endsAt === null) return null;
    if (this.#phase === 'answering') return this.#endsAt + GRACE_MS;
    // Không tự chuyển câu khi host vắng mặt.
    return this.#isAutoPhase() && !this.#hostConnected ? null : this.#endsAt;
  }

  get title(): string {
    return this.#quiz.title;
  }

  /** Câu hỏi đúng như được chơi: đã trộn và đã đổi thời gian. Có đáp án đúng, không gửi đi. */
  get questions(): Question[] {
    return this.#questions;
  }

  /** Chỉ có trong `reveal`. */
  get round(): Round | null {
    if (this.#phase !== 'reveal') return null;
    return {
      index: this.#index,
      players: [...this.#players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        correctMs: p.correctMs,
        optionId: p.answer?.optionId ?? null,
        correct: p.result?.correct ?? false,
        points: p.result?.points ?? 0,
        ms: p.answer?.ms ?? 0,
      })),
    };
  }

  get settings(): GameSettings {
    return this.#settings;
  }

  // --- Điều khiển của host ---

  setSettings(settings: GameSettings): void {
    if (this.#phase !== 'lobby') throw new GameError('Chỉ đổi được cài đặt trước khi bắt đầu.');
    this.#settings = settings;
  }

  /** Dừng hoặc chạy lại đếm ngược tự chuyển. Bỏ qua nếu `step` đã cũ. */
  setPaused(step: number, paused: boolean): void {
    this.tick();
    if (step !== this.#step || !this.#isAutoPhase() || this.#durationMs === null) return;
    this.#endsAt = paused ? null : this.#now() + this.#durationMs;
  }

  setHostConnected(connected: boolean): void {
    if (connected === this.#hostConnected) return;
    this.#hostConnected = connected;
    // Host quay lại sau khi đã quá giờ thì đếm lại, để màn hình không nhảy ngay trước mắt.
    const expired = this.#endsAt !== null && this.#endsAt <= this.#now();
    if (connected && expired && this.#isAutoPhase() && this.#durationMs !== null) {
      this.#endsAt = this.#now() + this.#durationMs;
    }
  }

  // --- Người chơi ---

  addPlayer(id: string, name: string): void {
    if (this.#phase === 'podium' || this.#phase === 'ended') {
      throw new GameError('Trận này đã kết thúc.');
    }
    if (this.#locked) throw new GameError('Phòng đã khóa. Hãy nhờ chủ phòng mở khóa.');
    if (this.#players.size >= MAX_PLAYERS) throw new GameError('Phòng đã đủ người.');
    const key = nameKey(name);
    if ([...this.#players.values()].some((p) => nameKey(p.name) === key)) {
      throw new GameError('Tên này đã có người dùng. Hãy chọn tên khác.');
    }
    this.#players.set(id, {
      id,
      name,
      connected: true,
      score: 0,
      correctMs: 0,
      answer: null,
      result: null,
      previousRank: null,
    });
  }

  removePlayer(id: string): void {
    this.#players.delete(id);
    this.#closeIfAllAnswered();
  }

  /**
   * Mất kết nối không tự đóng câu hỏi, để người bị chớp mạng vài giây vẫn kịp trả lời.
   */
  setConnected(id: string, connected: boolean): void {
    const player = this.#players.get(id);
    if (player) player.connected = connected;
  }

  setLocked(locked: boolean): void {
    this.#locked = locked;
  }

  answer(playerId: string, questionId: string, optionId: string): void {
    const player = this.#players.get(playerId);
    if (!player) throw new GameError('Bạn không còn trong phòng.');
    this.tick();
    const question = this.#question();
    if (this.#phase !== 'answering' || question?.id !== questionId) {
      throw new GameError('Đã hết giờ trả lời câu này.');
    }
    if (!question.options.some((o) => o.id === optionId)) throw new GameError('Đáp án không hợp lệ.');
    if (player.answer) {
      // Gửi lại do mạng chập chờn thì coi như thành công.
      if (player.answer.optionId === optionId) return;
      throw new GameError('Bạn đã chốt đáp án khác.');
    }
    player.answer = { optionId, ms: this.#now() - this.#startedAt };
    this.#closeIfAllAnswered();
  }

  // --- Tiến trình ---

  /** Host bấm nút chính. Bỏ qua nếu `step` đã cũ. */
  advance(step: number): void {
    this.tick();
    if (step !== this.#step) return;
    switch (this.#phase) {
      case 'lobby':
        if (this.#players.size === 0) throw new GameError('Cần ít nhất một người chơi.');
        this.#questions = this.#prepareQuestions();
        return this.#openIntro();
      case 'intro':
        return this.#openAnswering();
      case 'answering':
        return this.#openReveal();
      case 'reveal':
        return this.#leaveReveal();
      case 'leaderboard':
        return this.#openIntro();
      case 'podium':
        return this.end();
      case 'ended':
        return;
    }
  }

  end(): void {
    if (this.#phase !== 'ended') this.#enter('ended');
  }

  /** Chuyển giai đoạn nếu đã tới giờ. Gọi thừa không có hại. */
  tick(): void {
    const at = this.timerAt;
    if (at === null || this.#now() < at) return;
    if (this.#phase === 'intro') this.#openAnswering();
    else if (this.#phase === 'answering') this.#openReveal();
    else if (this.#phase === 'reveal') this.#leaveReveal();
    else if (this.#phase === 'leaderboard') this.#openIntro();
  }

  #isAutoPhase(): boolean {
    return this.#phase === 'reveal' || this.#phase === 'leaderboard';
  }

  /** Thời gian tự chuyển, hoặc null nếu host tự bấm. */
  #autoMs(seconds: number): number | null {
    return this.#settings.autoAdvance ? seconds * 1000 : null;
  }

  #prepareQuestions(): Question[] {
    const { timeLimit, shuffleQuestions, shuffleOptions } = this.#settings;
    const questions = this.#quiz.questions.map((q) => ({
      ...q,
      // Câu đúng/sai giữ nguyên thứ tự để "Đúng" luôn ở cùng một chỗ.
      options: shuffleOptions && q.kind === 'choice' ? this.#shuffle(q.options) : q.options,
      timeLimit: timeLimit === 'quiz' ? q.timeLimit : timeLimit === 'none' ? null : timeLimit,
    }));
    return shuffleQuestions ? this.#shuffle(questions) : questions;
  }

  /** Fisher-Yates trên một bản sao. */
  #shuffle<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(this.#random() * (i + 1));
      [result[i], result[j]] = [result[j] as T, result[i] as T];
    }
    return result;
  }

  #leaveReveal(): void {
    // Câu cuối vào thẳng podium, để bảng xếp hạng không lộ trước người thắng.
    if (this.#isLast()) this.#enter('podium');
    else if (this.#settings.showLeaderboard) {
      this.#enter('leaderboard', this.#autoMs(this.#settings.leaderboardSeconds));
    } else this.#openIntro();
  }

  #enter(phase: Phase, durationMs: number | null = null): void {
    this.#phase = phase;
    this.#step += 1;
    this.#startedAt = this.#now();
    this.#durationMs = durationMs;
    this.#endsAt = durationMs === null ? null : this.#startedAt + durationMs;
  }

  #openIntro(): void {
    this.#index += 1;
    for (const player of this.#players.values()) {
      player.answer = null;
      player.result = null;
    }
    this.#enter('intro', this.#settings.introSeconds * 1000);
  }

  #openAnswering(): void {
    const limit = this.#question()?.timeLimit ?? null;
    this.#enter('answering', limit === null ? null : limit * 1000);
  }

  #openReveal(): void {
    const question = this.#question();
    if (!question) return;
    const before = new Map(this.#ranking().map((p) => [p.id, p.rank]));
    for (const player of this.#players.values()) {
      player.previousRank = this.#index === 0 ? null : (before.get(player.id) ?? null);
      const correct = player.answer?.optionId === question.correctId;
      const ms = player.answer?.ms ?? 0;
      const points = correct ? pointsFor(ms, question.timeLimit, question.multiplier) : 0;
      player.result = { correct, points };
      player.score += points;
      // Lịch sử lưu thời gian theo mili giây nguyên. Dùng cùng độ chính xác để phân hạng.
      if (correct) player.correctMs += Math.round(ms);
    }
    this.#enter('reveal', this.#autoMs(this.#settings.revealSeconds));
  }

  #closeIfAllAnswered(): void {
    if (this.#phase !== 'answering') return;
    const waiting = [...this.#players.values()].filter((p) => p.connected || p.answer);
    if (waiting.length > 0 && waiting.every((p) => p.answer)) this.#openReveal();
  }

  #question(): Question | undefined {
    return this.#questions[this.#index];
  }

  #isLast(): boolean {
    return this.#index >= this.#questions.length - 1;
  }

  // --- Dữ liệu gửi ra ngoài ---

  /** Cùng điểm và cùng thời gian thì cùng hạng. */
  #ranking(): RankedPlayer[] {
    const sorted = [...this.#players.values()].sort(
      (a, b) => b.score - a.score || a.correctMs - b.correctMs,
    );
    let rank = 0;
    return sorted.map((p, i) => {
      const prev = sorted[i - 1];
      if (!prev || prev.score !== p.score || prev.correctMs !== p.correctMs) rank = i + 1;
      return {
        id: p.id,
        name: p.name,
        score: p.score,
        rank,
        gained: p.result?.points ?? 0,
        previousRank: p.previousRank,
        podiumPlace: podiumPlace(rank, p.score),
      };
    });
  }

  #common() {
    return {
      phase: this.#phase,
      step: this.#step,
      questionNumber: this.#index + 1,
      questionCount: this.#questions.length,
      now: this.#now(),
      startedAt: this.#startedAt,
      endsAt: this.#endsAt,
      duration: this.#durationMs === null ? null : this.#durationMs / 1000,
    };
  }

  /** Liệt kê từng trường một cách tường minh để `correctId` không thể lọt ra ngoài. */
  #publicQuestion(): PublicQuestion | null {
    const q = this.#question();
    if (!q || !['intro', 'answering', 'reveal'].includes(this.#phase)) return null;
    return {
      id: q.id,
      kind: q.kind,
      text: q.text,
      options: this.#phase === 'intro' ? [] : q.options.map(({ id, text }) => ({ id, text })),
      multiplier: q.multiplier,
      image: q.image,
    };
  }

  hostView(): HostView {
    const players = [...this.#players.values()];
    const question = this.#question();
    const revealing = this.#phase === 'reveal' && question;
    return {
      ...this.#common(),
      title: this.#quiz.title,
      settings: this.#settings,
      locked: this.#locked,
      players: players.map(({ id, name, connected }) => ({ id, name, connected })),
      question: this.#publicQuestion(),
      answeredCount: players.filter((p) => p.answer).length,
      reveal: revealing
        ? {
            correctId: question.correctId,
            counts: Object.fromEntries(
              question.options.map((o) => [
                o.id,
                players.filter((p) => p.answer?.optionId === o.id).length,
              ]),
            ),
          }
        : null,
      ranking: this.#phase === 'leaderboard' || this.#phase === 'podium' ? this.#ranking() : [],
    };
  }

  /** Dựng view cho mọi người chơi trong một lượt, chỉ xếp hạng một lần. */
  playerViews(): Map<string, PlayerView> {
    const common = this.#common();
    const publicQuestion = this.#publicQuestion();
    const question = this.#question();
    const correctText = question?.options.find((o) => o.id === question.correctId)?.text ?? '';
    return new Map(
      this.#ranking().map(({ id, name, score, rank, podiumPlace: place }) => {
        const player = this.#players.get(id);
        const view: PlayerView = {
          ...common,
          name,
          score,
          rank,
          podiumPlace: place,
          playerCount: this.#players.size,
          question: publicQuestion,
          answeredId: player?.answer?.optionId ?? null,
          result:
            this.#phase === 'reveal' && player?.result
              ? { ...player.result, correctId: question?.correctId ?? '', correctText }
              : null,
        };
        return [id, view];
      }),
    );
  }

  playerView(id: string): PlayerView | undefined {
    return this.playerViews().get(id);
  }
}

function podiumPlace(rank: number, score: number): PodiumPlace {
  return score > 0 && (rank === 1 || rank === 2 || rank === 3) ? rank : null;
}

function nameKey(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase('vi');
}
