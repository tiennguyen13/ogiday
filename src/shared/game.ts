/** Kiểu dữ liệu gửi giữa server và client. Không chứa logic. */

export const NAME_MAX = 20;
export const PIN_LENGTH = 6;
/** Lỗi khi PIN không khớp phòng nào. Người chơi so khớp để mở lại ô nhập PIN. */
export const ROOM_NOT_FOUND = 'Không tìm thấy phòng với mã PIN này.';
export const MAX_PLAYERS = 200;

/** Hệ số nhân điểm của một câu. */
export const MULTIPLIERS = [1, 2, 3] as const;
export type Multiplier = (typeof MULTIPLIERS)[number];

export type QuestionKind = 'choice' | 'boolean';
export type Option = { id: string; text: string };
/** Ảnh nằm ở `/media/<id>.webp`. */
export type QuestionImage = { id: string; alt: string; decorative?: boolean };

export type Question = {
  id: string;
  kind: QuestionKind;
  text: string;
  options: Option[];
  correctId: string;
  /** Giây. `null` nghĩa là không giới hạn giờ. */
  timeLimit: number | null;
  multiplier: Multiplier;
  image: QuestionImage | null;
};
export type Quiz = { title: string; questions: Question[] };

/** Các mức chọn trong bảng cài đặt, tính bằng giây. */
export const SETTING_CHOICES = {
  introSeconds: [3, 5, 10],
  timeLimit: ['quiz', 10, 20, 30, 60, 'none'],
  revealSeconds: [3, 6, 10, 20],
  leaderboardSeconds: [3, 5, 10],
} as const;

export type GameSettings = {
  /** Đếm ngược trước khi hiện đáp án để chọn. */
  introSeconds: number;
  /** `quiz`: theo từng câu hỏi. `none`: không giới hạn giờ. */
  timeLimit: number | 'quiz' | 'none';
  /** Tự sang màn hình kế tiếp sau khi công bố đáp án và sau bảng xếp hạng. */
  autoAdvance: boolean;
  revealSeconds: number;
  leaderboardSeconds: number;
  showLeaderboard: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
};

export const DEFAULT_SETTINGS: GameSettings = {
  introSeconds: 3,
  timeLimit: 'quiz',
  autoAdvance: true,
  revealSeconds: 6,
  leaderboardSeconds: 5,
  showLeaderboard: true,
  shuffleQuestions: false,
  shuffleOptions: false,
};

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
  /** Giờ server lúc gửi, để client ước lượng đồng hồ ngay từ tin đầu tiên. */
  now: number;
  /** Giờ server khi giai đoạn hiện tại bắt đầu. */
  startedAt: number;
  /** Giờ server khi giai đoạn hiện tại kết thúc; null nếu chờ host. */
  endsAt: number | null;
  /** Độ dài của giai đoạn có đếm ngược, tính bằng giây. */
  duration: number | null;
};

/** Câu hỏi như client được thấy. Không bao giờ có đáp án đúng. */
export type PublicQuestion = {
  id: string;
  kind: QuestionKind;
  text: string;
  /** Rỗng trong `intro`. */
  options: Option[];
  multiplier: Multiplier;
  image: QuestionImage | null;
};

/** Bục mà người chơi đứng. Người đồng hạng đứng chung; 0 điểm thì không lên bục. */
export type PodiumPlace = 1 | 2 | 3 | null;

export type RankedPlayer = {
  id: string;
  name: string;
  score: number;
  rank: number;
  /** Điểm vừa được cộng ở câu gần nhất. */
  gained: number;
  /** Hạng trước câu gần nhất; null ở câu đầu tiên. */
  previousRank: number | null;
  podiumPlace: PodiumPlace;
};

/** Lúc công bố hạng 1, 2, 3 trên podium, tính từ khi mở màn hình. */
export const PODIUM_STEPS_MS = [2800, 1600, 500] as const;

export type HostView = Common & {
  title: string;
  settings: GameSettings;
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
  podiumPlace: PodiumPlace;
  playerCount: number;
  question: PublicQuestion | null;
  answeredId: string | null;
  /** Chỉ có trong `reveal`. */
  result: { correct: boolean; points: number; correctId: string; correctText: string } | null;
};

/** Thông tin phòng mà engine không biết. */
export type HostState = {
  roomId: string;
  pin: string;
  joinUrls: string[];
  game: HostView;
  /** Số câu đã công bố mà server chưa ghi được vào lịch sử; server sẽ thử lại. */
  unsavedRounds: number;
};

export type RoomAction =
  | { type: 'advance'; step: number }
  | { type: 'settings'; settings: GameSettings }
  | { type: 'pause'; step: number; paused: boolean }
  | { type: 'lock'; locked: boolean }
  | { type: 'kick'; playerId: string }
  | { type: 'end' };

export type HostCommand = { type: 'create'; quizId: string } | (RoomAction & { roomId: string });

export type Ack<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };

export type HostServerEvents = {
  state: (state: HostState | null) => void;
  /** Điều host cần biết mà không gắn với phòng đang mở, như lịch sử trận vừa xong bị thiếu. */
  notice: (message: string) => void;
};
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
  join: (input: { pin: string; name: string; token: string }, ack: (result: Ack<{ token: string }>) => void) => void;
  answer: (input: { questionId: string; optionId: string }, ack: (result: Ack) => void) => void;
  clock: (ack: (serverNow: number) => void) => void;
};
