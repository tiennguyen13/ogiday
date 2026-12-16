import type { QuestionKind } from '../../shared/game.ts';

export type AnswerColor = 'coral' | 'sun' | 'mint' | 'sky';

/** Thứ tự cố định: đáp án thứ n luôn có cùng màu và hình. */
export const ANSWER_COLORS: AnswerColor[] = ['coral', 'sun', 'mint', 'sky'];

/** Câu đúng/sai dùng chiếc lá cho "Đúng" và ngọn lửa cho "Sai". */
const BOOLEAN_COLORS: AnswerColor[] = ['mint', 'coral'];

export function answerColor(kind: QuestionKind, index: number): AnswerColor {
  return (kind === 'boolean' ? BOOLEAN_COLORS : ANSWER_COLORS)[index] ?? 'sky';
}
