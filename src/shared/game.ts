/** Kiểu dữ liệu gửi giữa server và client. Không chứa logic. */

export const INTRO_MS = 3000;
export const NAME_MAX = 20;
export const PIN_LENGTH = 6;
export const MAX_PLAYERS = 200;

export type QuestionKind = 'choice' | 'boolean';
export type Option = { id: string; text: string };

export type Question = {
  id: string;
  kind: QuestionKind;
  text: string;
  options: Option[];
  correctId: string;
  /** Giây. `null` nghĩa là không giới hạn giờ. */
  timeLimit: number | null;
};
export type Quiz = { title: string; questions: Question[] };

export type Phase =
  | 'lobby'
  | 'intro'
  | 'answering'
  | 'reveal'
  | 'leaderboard'
  | 'podium'
  | 'ended';

type Common = {
  phase: Phase;
  /** Tăng mỗi lần đổi màn hình. Lệnh của host phải kèm số này để bấm đúp không nhảy hai bước. */
  step: number;
  questionNumber: number;
  questionCount: number;
  /** Giờ server khi giai đoạn hiện tại kết thúc; null nếu chờ host. */
  endsAt: number | null;
};

/** Câu hỏi như client được thấy. Không bao giờ có đáp án đúng. */
export type PublicQuestion = {
  id: string;
  kind: QuestionKind;
  text: string;
  /** Rỗng trong `intro`. */
  options: Option[];
  timeLimit: number | null;
};

export type RankedPlayer = { id: string; name: string; score: number; rank: number };

export type HostView = Common & {
  title: string;
  locked: boolean;
  players: { id: string; name: string; connected: boolean }[];
  question: PublicQuestion | null;
  answeredCount: number;
  /** Chỉ có trong `reveal`. */
  reveal: { correctId: string; counts: Record<string, number> } | null;
  /** Chỉ có trong `leaderboard` và `podium`, đã xếp hạng. */
  ranking: RankedPlayer[];
};

export type PlayerView = Common & {
  name: string;
  score: number;
  rank: number;
  playerCount: number;
  question: PublicQuestion | null;
  answeredId: string | null;
  /** Chỉ có trong `reveal`. */
  result: { correct: boolean; points: number; correctText: string } | null;
};

/** Thông tin phòng mà engine không biết. */
export type HostState = { pin: string; joinUrls: string[]; game: HostView };

export type HostCommand =
  | { type: 'create' }
  | { type: 'advance'; step: number }
  | { type: 'lock'; locked: boolean }
  | { type: 'kick'; playerId: string }
  | { type: 'end' };

export type Ack<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };

export type HostServerEvents = { state: (state: HostState | null) => void };
export type HostClientEvents = {
  command: (command: HostCommand, ack: (result: Ack) => void) => void;
  clock: (ack: (serverNow: number) => void) => void;
};

export type ByeReason = 'expired' | 'kicked' | 'replaced';
export type PlayerServerEvents = {
  state: (view: PlayerView) => void;
  bye: (reason: ByeReason) => void;
};
export type PlayerClientEvents = {
  join: (input: { pin: string; name: string }, ack: (result: Ack<{ token: string }>) => void) => void;
  answer: (input: { questionId: string; optionId: string }, ack: (result: Ack) => void) => void;
  clock: (ack: (serverNow: number) => void) => void;
};
