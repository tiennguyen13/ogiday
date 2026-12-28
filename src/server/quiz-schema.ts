import { z } from 'zod';
import { MULTIPLIERS, type Question } from '../shared/game.ts';
import {
  ALT_MAX, ANSWER_MAX, OPTIONS_MAX, OPTIONS_MIN, QUESTION_MAX, QUESTIONS_MAX, TIME_MAX, TIME_MIN, TITLE_MAX,
} from '../shared/quiz.ts';
import { MEDIA_ID } from './media.ts';

const id = z.string().min(1).max(64);

/** Bản đang soạn được phép thiếu nội dung, nhưng cấu trúc phải luôn đúng. */
const question: z.ZodType<Question> = z
  .object({
    id,
    kind: z.enum(['choice', 'boolean']),
    text: z.string().max(QUESTION_MAX),
    options: z.array(z.object({ id, text: z.string().max(ANSWER_MAX) })).min(OPTIONS_MIN).max(OPTIONS_MAX),
    correctId: z.string().max(64),
    timeLimit: z.number().int().min(TIME_MIN).max(TIME_MAX).nullable(),
    multiplier: z.literal(MULTIPLIERS).default(1),
    image: z.object({
      id: z.string().regex(MEDIA_ID),
      alt: z.string().max(ALT_MAX),
      decorative: z.boolean().optional(),
    }).transform(({ decorative, ...image }) => decorative ? { ...image, decorative } : image).nullable(),
  })
  .refine((q) => new Set(q.options.map((o) => o.id)).size === q.options.length)
  .refine((q) => q.kind === 'choice' || q.options.length === 2);

export const quizBody = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX),
  questions: z.array(question).max(QUESTIONS_MAX).refine((list) => new Set(list.map((q) => q.id)).size === list.length),
});
export const quizUpdate = quizBody.extend({ revision: z.number().int().positive() });
