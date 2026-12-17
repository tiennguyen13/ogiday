import type { GameSummary } from '../../shared/history.ts';

const dateTime = new Intl.DateTimeFormat('vi', { dateStyle: 'medium', timeStyle: 'short' });
const number = new Intl.NumberFormat('vi');
const percent = new Intl.NumberFormat('vi', { style: 'percent' });

export const formatDate = (ms: number) => dateTime.format(ms);
export const formatNumber = (n: number) => number.format(n);
export const formatPercent = (n: number) => percent.format(n);

/**
 * Lịch sử chỉ mở được khi không có phòng nào, nên trận chưa có giờ kết thúc luôn là trận bị ngắt.
 */
export function playedText({ playedCount, questionCount, endedAt }: GameSummary): string {
  const count = playedCount < questionCount ? `${playedCount}/${questionCount} câu` : `${questionCount} câu`;
  if (endedAt === null) return `${count}, bị ngắt do server tắt`;
  return playedCount < questionCount ? `${count}, dừng sớm` : count;
}
