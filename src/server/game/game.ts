import {
  INTRO_MS,
  MAX_PLAYERS,
  type HostView,
  type Phase,
  type PlayerView,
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
};

export class GameError extends Error {}

type Options = { now: () => number; introMs?: number };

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
  readonly #players = new Map<string, Player>();
  readonly #quiz: Quiz;
  readonly #now: () => number;
  readonly #introMs: number;

  constructor(quiz: Quiz, { now, introMs = INTRO_MS }: Options) {
    if (quiz.questions.length === 0) throw new GameError('Bộ câu hỏi chưa có câu nào.');
    this.#quiz = quiz;
    this.#now = now;
    this.#introMs = introMs;
  }

  get phase(): Phase {
    return this.#phase;
  }

  /** Thời điểm cần gọi `tick()`, hoặc null nếu đang chờ host. */
  get timerAt(): number | null {
    if (this.#endsAt === null) return null;
    return this.#phase === 'answering' ? this.#endsAt + GRACE_MS : this.#endsAt;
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
        return this.#openIntro();
      case 'intro':
        return this.#openAnswering();
      case 'answering':
        return this.#openReveal();
      case 'reveal':
        // Câu cuối vào thẳng podium, để bảng xếp hạng không lộ trước người thắng.
        return this.#enter(this.#isLast() ? 'podium' : 'leaderboard');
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
  }

  #enter(phase: Phase, durationMs: number | null = null): void {
    this.#phase = phase;
    this.#step += 1;
    this.#startedAt = this.#now();
    this.#endsAt = durationMs === null ? null : this.#startedAt + durationMs;
  }

  #openIntro(): void {
    this.#index += 1;
    for (const player of this.#players.values()) {
      player.answer = null;
      player.result = null;
    }
    this.#enter('intro', this.#introMs);
  }

  #openAnswering(): void {
    const limit = this.#question()?.timeLimit ?? null;
    this.#enter('answering', limit === null ? null : limit * 1000);
  }

  #openReveal(): void {
    const question = this.#question();
    if (!question) return;
    for (const player of this.#players.values()) {
      const correct = player.answer?.optionId === question.correctId;
      const ms = player.answer?.ms ?? 0;
      const points = correct ? pointsFor(ms, question.timeLimit) : 0;
      player.result = { correct, points };
      player.score += points;
      if (correct) player.correctMs += ms;
    }
    this.#enter('reveal');
  }

  #closeIfAllAnswered(): void {
    if (this.#phase !== 'answering') return;
    const waiting = [...this.#players.values()].filter((p) => p.connected || p.answer);
    if (waiting.length > 0 && waiting.every((p) => p.answer)) this.#openReveal();
  }

  #question(): Question | undefined {
    return this.#quiz.questions[this.#index];
  }

  #isLast(): boolean {
    return this.#index >= this.#quiz.questions.length - 1;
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
      return { id: p.id, name: p.name, score: p.score, rank };
    });
  }

  #common() {
    return {
      phase: this.#phase,
      step: this.#step,
      questionNumber: this.#index + 1,
      questionCount: this.#quiz.questions.length,
      endsAt: this.#endsAt,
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
      timeLimit: q.timeLimit,
    };
  }

  hostView(): HostView {
    const players = [...this.#players.values()];
    const question = this.#question();
    const revealing = this.#phase === 'reveal' && question;
    return {
      ...this.#common(),
      title: this.#quiz.title,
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
      this.#ranking().map(({ id, name, score, rank }) => {
        const player = this.#players.get(id);
        const view: PlayerView = {
          ...common,
          name,
          score,
          rank,
          playerCount: this.#players.size,
          question: publicQuestion,
          answeredId: player?.answer?.optionId ?? null,
          result:
            this.#phase === 'reveal' && player?.result ? { ...player.result, correctText } : null,
        };
        return [id, view];
      }),
    );
  }

  playerView(id: string): PlayerView | undefined {
    return this.playerViews().get(id);
  }
}

function nameKey(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase('vi');
}
