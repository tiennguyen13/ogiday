import type { Question } from './game.ts';

export type GameSummary = {
  id: string;
  title: string;
  startedAt: number;
  /** null nếu lịch sử chưa ghi được thời điểm kết thúc. */
  endedAt: number | null;
  playerCount: number;
  /** Số câu đã chơi xong trên tổng số câu của bộ. */
  playedCount: number;
  questionCount: number;
};

export type AnswerRecord = {
  questionIndex: number;
  /** null: không trả lời. */
  optionId: string | null;
  correct: boolean;
  points: number;
  ms: number;
};

export type PlayerRecord = {
  id: string;
  name: string;
  score: number;
  rank: number;
  answers: AnswerRecord[];
};

export type GameDetail = GameSummary & {
  /** Chỉ gồm các câu đã chơi xong. */
  questions: Question[];
  players: PlayerRecord[];
};
