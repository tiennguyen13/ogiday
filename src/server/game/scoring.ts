const MAX_POINTS = 1000;

/** Trả lời đúng ngay lập tức được 1000 điểm, đúng ở giây cuối được 500. */
export function pointsFor(ms: number, timeLimit: number | null): number {
  if (timeLimit === null) return MAX_POINTS;
  const ratio = Math.min(1, Math.max(0, ms / (timeLimit * 1000)));
  return Math.round(MAX_POINTS * (1 - ratio / 2));
}
