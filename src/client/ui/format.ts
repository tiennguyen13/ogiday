const dateTime = new Intl.DateTimeFormat('vi', { dateStyle: 'medium', timeStyle: 'short' });
const number = new Intl.NumberFormat('vi');
const percent = new Intl.NumberFormat('vi', { style: 'percent' });

export const formatDate = (ms: number) => dateTime.format(ms);
export const formatNumber = (n: number) => number.format(n);
export const formatPercent = (n: number) => percent.format(n);
