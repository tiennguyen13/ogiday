import type { Option, Question, Quiz } from './game.ts';

export const TITLE_MAX = 100;
export const QUESTION_MAX = 200;
export const ANSWER_MAX = 100;
export const ALT_MAX = 200;
export const QUESTIONS_MAX = 100;
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 4;
export const TIME_MIN = 5;
export const TIME_MAX = 240;
export const DEFAULT_TIME = 20;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Bộ câu hỏi đang soạn: được phép còn thiếu. Dùng `quizProblems` trước khi chơi. */
export type StoredQuiz = Quiz & { id: string; revision: number };
export type QuizSummary = {
  id: string;
  title: string;
  questionCount: number;
  unfinishedCount: number;
  updatedAt: number;
};

/** Không dùng crypto.randomUUID vì hàm đó không có khi mở qua HTTP bằng IP LAN. */
export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

export const booleanOptions = (): Option[] => [
  { id: newId(), text: 'Đúng' },
  { id: newId(), text: 'Sai' },
];

export function newQuestion(): Question {
  return {
    id: newId(),
    kind: 'choice',
    text: '',
    options: Array.from({ length: OPTIONS_MAX }, () => ({ id: newId(), text: '' })),
    correctId: '',
    timeLimit: DEFAULT_TIME,
    multiplier: 1,
    image: null,
  };
}

/** Những gì còn thiếu để câu này chơi được. Rỗng nghĩa là đã xong. */
export function questionProblems(q: Question): string[] {
  const problems: string[] = [];
  if (!q.text.trim()) problems.push('Chưa có nội dung câu hỏi.');
  const empty = q.options.flatMap((o, i) => (o.text.trim() ? [] : [i + 1]));
  if (empty.length) problems.push(`Đáp án ${empty.join(', ')} còn trống.`);
  const texts = q.options.map((o) => o.text.trim().toLocaleLowerCase('vi')).filter(Boolean);
  if (new Set(texts).size < texts.length) problems.push('Có hai đáp án giống nhau.');
  if (!q.options.some((o) => o.id === q.correctId)) problems.push('Chưa chọn đáp án đúng.');
  if (q.image && !q.image.decorative && !q.image.alt.trim()) {
    problems.push('Thêm mô tả ảnh hoặc đánh dấu ảnh chỉ để trang trí.');
  }
  return problems;
}

export const unfinishedCount = (questions: Question[]) =>
  questions.filter((q) => questionProblems(q).length > 0).length;

/** Lý do chưa mở phòng được, hoặc null nếu sẵn sàng. */
export function quizProblem(quiz: Quiz): string | null {
  if (quiz.questions.length === 0) return 'Bộ câu hỏi chưa có câu nào.';
  const count = unfinishedCount(quiz.questions);
  return count ? `Còn ${count} câu chưa xong. Hãy sửa trước khi mở phòng.` : null;
}
