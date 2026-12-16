import { MULTIPLIERS, type Multiplier, type Question } from './game.ts';
import {
  ANSWER_MAX,
  booleanOptions,
  DEFAULT_TIME,
  newId,
  OPTIONS_MIN,
  QUESTION_MAX,
  QUESTIONS_MAX,
  TIME_MAX,
  TIME_MIN,
} from './quiz.ts';

export class CsvError extends Error {}

/** Đọc file thành chữ. Từ chối bảng mã cũ, vì tiếng Việt trong đó đã hỏng hoặc không chắc chắn. */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new CsvError(
      'File không dùng bảng mã UTF-8 nên chữ tiếng Việt sẽ bị lỗi. Trong Excel, hãy lưu lại với loại "CSV UTF-8".',
    );
  }
}

/** Excel dùng dấu phẩy, chấm phẩy hoặc tab tùy cài đặt vùng của máy. */
function detectDelimiter(text: string): string {
  const counts = new Map([',', ';', '\t'].map((d) => [d, 0]));
  let quoted = false;
  for (const char of text.slice(0, 5000)) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ',';
}

type Row = { line: number; cells: string[] };

/** Phân tích CSV theo RFC 4180: ô trong ngoặc kép có thể chứa dấu phân cách và xuống dòng. */
export function parseCsv(input: string): Row[] {
  const text = input.replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;
  const endRow = () => {
    cells.push(cell);
    rows.push({ line: startLine, cells: cells.map((c) => c.trim()) });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i] as string;
    if (char === '\n') line += 1;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (char === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (char === '\n') {
      endRow();
      startLine = line;
    } else if (char !== '\r') cell += char;
  }
  if (quoted) throw new CsvError('File có dấu ngoặc kép (") mở mà không đóng.');
  if (cell || cells.length) endRow();
  return rows.filter((r) => r.cells.some(Boolean));
}

const plain = (s: string) =>
  s
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd')
    .replace(/\s+/g, ' ')
    .trim();

type Columns = { question: number; answers: number[]; correct: number; time: number; multiplier: number };

/** Nhận tiêu đề của file mẫu Ô Gì Đây? và tiêu đề tiếng Anh kiểu Kahoot. */
function findColumns(cells: string[]): Columns | null {
  const headers = cells.map(plain);
  const find = (...prefixes: string[]) =>
    headers.findIndex((h) => prefixes.some((p) => h.startsWith(p)));
  const question = find('cau hoi', 'question');
  const answers = [1, 2, 3, 4].map((n) => find(`dap an ${n}`, `answer ${n}`)).filter((i) => i >= 0);
  const correct = find('dap an dung', 'correct');
  if (question < 0 || answers.length < OPTIONS_MIN || correct < 0) return null;
  const time = find('thoi gian', 'time');
  return { question, answers, correct, time, multiplier: find('he so', 'multiplier') };
}

export type ImportResult = {
  questions: Question[];
  /** Những dòng không nhập được, kèm lý do. */
  errors: { line: number; text: string; message: string }[];
};

export function importQuestions(input: string): ImportResult {
  const rows = parseCsv(input);
  // File mẫu của Kahoot có vài dòng hướng dẫn phía trên tiêu đề.
  const headerIndex = rows.slice(0, 20).findIndex((r) => findColumns(r.cells));
  const columns = findColumns(rows[headerIndex]?.cells ?? []);
  if (!columns) {
    throw new CsvError(
      'Không tìm thấy dòng tiêu đề. File cần có các cột: Câu hỏi, Đáp án 1, Đáp án 2, Đáp án đúng.',
    );
  }
  const result: ImportResult = { questions: [], errors: [] };
  for (const { line, cells } of rows.slice(headerIndex + 1)) {
    const text = cells[columns.question] ?? '';
    // Bỏ qua dòng trống có sẵn số thứ tự.
    if (!text && columns.answers.every((i) => !cells[i])) continue;
    try {
      if (result.questions.length >= QUESTIONS_MAX) {
        throw new CsvError(`Mỗi bộ có tối đa ${QUESTIONS_MAX} câu.`);
      }
      result.questions.push(toQuestion(text, cells, columns));
    } catch (error) {
      if (!(error instanceof CsvError)) throw error;
      result.errors.push({ line, text, message: error.message });
    }
  }
  if (!result.questions.length && !result.errors.length) {
    throw new CsvError('File chưa có câu hỏi nào bên dưới dòng tiêu đề.');
  }
  return result;
}

function toQuestion(text: string, cells: string[], columns: Columns): Question {
  if (!text) throw new CsvError('Thiếu nội dung câu hỏi.');
  if (text.length > QUESTION_MAX) throw new CsvError(`Câu hỏi dài quá ${QUESTION_MAX} ký tự.`);
  const answers = columns.answers.map((i) => cells[i] ?? '');
  const filled = answers.filter(Boolean);
  if (filled.length < OPTIONS_MIN) throw new CsvError(`Cần ít nhất ${OPTIONS_MIN} đáp án.`);
  if (filled.some((a) => a.length > ANSWER_MAX)) {
    throw new CsvError(`Có đáp án dài quá ${ANSWER_MAX} ký tự.`);
  }
  if (new Set(filled.map((a) => a.toLocaleLowerCase('vi'))).size < filled.length) {
    throw new CsvError('Có hai đáp án giống nhau.');
  }
  const correct = findCorrect(cells[columns.correct] ?? '', answers);
  const base = {
    id: newId(),
    text,
    timeLimit: parseTime(cells[columns.time] ?? ''),
    multiplier: parseMultiplier(cells[columns.multiplier] ?? ''),
    image: null,
  };

  const isTrue = (a: string) => ['dung', 'true'].includes(plain(a));
  const isFalse = (a: string) => ['sai', 'false'].includes(plain(a));
  if (filled.length === 2 && filled.some(isTrue) && filled.some(isFalse)) {
    const options = booleanOptions();
    const correctId = options[isTrue(correct) ? 0 : 1]?.id ?? '';
    return { ...base, kind: 'boolean', options, correctId };
  }
  const options = filled.map((answer) => ({ id: newId(), text: answer }));
  const correctId = options[filled.indexOf(correct)]?.id ?? '';
  return { ...base, kind: 'choice', options, correctId };
}

/** Nhận số 1-4, chữ A-D, hoặc chính nội dung đáp án. */
function findCorrect(value: string, answers: string[]): string {
  if (!value) throw new CsvError('Chưa ghi đáp án đúng.');
  const same = answers.find((a) => a && a.toLocaleLowerCase('vi') === value.toLocaleLowerCase('vi'));
  // Đáp án có thể chính là con số (ví dụ "2"), nhưng cột này ưu tiên nghĩa là số thứ tự.
  const index = /^[1-4]$/.test(value) ? Number(value) - 1 : 'abcd'.indexOf(value.toLowerCase());
  if (value.length === 1 && index >= 0) {
    const answer = answers[index];
    if (answer) return answer;
    if (!same) throw new CsvError(`Đáp án đúng là "${value}" nhưng đáp án đó còn trống.`);
  }
  if (same) return same;
  if (/^[1-4a-d](\s*[,;]\s*[1-4a-d])+$/i.test(value)) {
    throw new CsvError('Mỗi câu chỉ được có một đáp án đúng.');
  }
  throw new CsvError(`Đáp án đúng "${value}" không khớp đáp án nào. Hãy ghi số từ 1 đến 4.`);
}

function parseTime(value: string): number | null {
  if (!value) return DEFAULT_TIME;
  if (['0', 'khong', 'khong gioi han'].includes(plain(value))) return null;
  const seconds = Number(value.replace(/\s*(giây|s|sec)$/i, ''));
  if (!Number.isInteger(seconds) || seconds < TIME_MIN || seconds > TIME_MAX) {
    throw new CsvError(`Thời gian phải là số giây từ ${TIME_MIN} đến ${TIME_MAX}, hoặc 0.`);
  }
  return seconds;
}

/** Nhận "2", "x2", "2x" và "×2". */
function parseMultiplier(value: string): Multiplier {
  if (!value) return 1;
  const multiplier = Number(value.replace(/^[x×]\s*|\s*[x×]$/i, ''));
  const known = MULTIPLIERS.find((m) => m === multiplier);
  if (!known) throw new CsvError(`Hệ số "${value}" không hợp lệ. Hãy ghi 1, 2 hoặc 3.`);
  return known;
}

/**
 * Xuất CSV có BOM để Excel đọc đúng tiếng Việt. Chữ bắt đầu bằng ký tự công thức được thêm
 * dấu nháy, vì tên người chơi là dữ liệu lạ và Excel có thể chạy nó như công thức.
 */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (value: string | number) => {
    if (typeof value === 'number') return String(value);
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",;\t\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export const templateCsv = () =>
  toCsv([
    ['Câu hỏi', 'Đáp án 1', 'Đáp án 2', 'Đáp án 3', 'Đáp án 4', 'Đáp án đúng', 'Thời gian', 'Hệ số'],
    ['Thủ đô của Việt Nam là thành phố nào?', 'Huế', 'Hà Nội', 'Đà Nẵng', 'Cần Thơ', 2, 20, 1],
    ['Bạch tuộc có ba trái tim.', 'Đúng', 'Sai', '', '', 1, 15, 2],
  ]);
