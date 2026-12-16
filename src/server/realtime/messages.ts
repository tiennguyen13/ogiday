import { z } from 'zod';
import {
  NAME_MAX,
  PIN_LENGTH,
  SETTING_CHOICES,
  type GameSettings,
  type HostCommand,
} from '../../shared/game.ts';

const id = z.string().min(1).max(64);

/** Bỏ ký tự điều khiển, ký tự vô hình và ký tự đảo chiều chữ, rồi gộp khoảng trắng. */
const name = z
  .string()
  .max(200)
  .transform((s) => s.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim())
  .refine((s) => s.length >= 1 && s.length <= NAME_MAX);

export const joinMessage = z.object({
  pin: z.string().regex(new RegExp(`^\\d{${PIN_LENGTH}}$`)),
  name,
});
export const answerMessage = z.object({ questionId: id, optionId: id });

const settings: z.ZodType<GameSettings> = z.object({
  introSeconds: z.literal(SETTING_CHOICES.introSeconds),
  timeLimit: z.literal(SETTING_CHOICES.timeLimit),
  autoAdvance: z.boolean(),
  revealSeconds: z.literal(SETTING_CHOICES.revealSeconds),
  leaderboardSeconds: z.literal(SETTING_CHOICES.leaderboardSeconds),
  showLeaderboard: z.boolean(),
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
});

const step = z.number().int().nonnegative();

export const hostCommand: z.ZodType<HostCommand> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('create'), quizId: id }),
  z.object({ type: z.literal('advance'), step }),
  z.object({ type: z.literal('settings'), settings }),
  z.object({ type: z.literal('pause'), step, paused: z.boolean() }),
  z.object({ type: z.literal('lock'), locked: z.boolean() }),
  z.object({ type: z.literal('kick'), playerId: id }),
  z.object({ type: z.literal('end') }),
]);
