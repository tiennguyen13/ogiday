import type { Multiplier } from '../../shared/game.ts';

const MAX_POINTS = 1000;

/** Trả lời đúng ngay lập tức được 1000 điểm, đúng ở giây cuối được 500, rồi nhân hệ số của câu. */
export function pointsFor(ms: number, timeLimit: number | null, multiplier: Multiplier = 1): number {
  if (timeLimit === null) return MAX_POINTS * multiplier;
  const ratio = Math.min(1, Math.max(0, ms / (timeLimit * 1000)));
  return Math.round(MAX_POINTS * (1 - ratio / 2)) * multiplier;
}
