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
  token: z.string().regex(/^[0-9a-f]{64}$/),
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
  z.object({ type: z.literal('advance'), roomId: id, step }),
  z.object({ type: z.literal('settings'), roomId: id, settings }),
  z.object({ type: z.literal('pause'), roomId: id, step, paused: z.boolean() }),
  z.object({ type: z.literal('lock'), roomId: id, locked: z.boolean() }),
  z.object({ type: z.literal('kick'), roomId: id, playerId: id }),
  z.object({ type: z.literal('end'), roomId: id }),
]);
