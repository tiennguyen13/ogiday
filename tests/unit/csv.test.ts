import { describe, expect, it } from 'vitest';
import { decodeCsv, importQuestions, parseCsv, templateCsv, toCsv } from '../../src/shared/csv.ts';
import { questionProblems } from '../../src/shared/quiz.ts';

const HEADER = 'Câu hỏi,Đáp án 1,Đáp án 2,Đáp án 3,Đáp án 4,Đáp án đúng,Thời gian';
const load = (...lines: string[]) => importQuestions([HEADER, ...lines].join('\n'));
const correctText = (result: ReturnType<typeof load>, i = 0) => {
  const q = result.questions[i];
  return q?.options.find((o) => o.id === q.correctId)?.text;
};

describe('đọc CSV', () => {
  it('hiểu ngoặc kép, dấu phẩy, xuống dòng trong ô và số dòng', () => {
    expect(parseCsv('a,"b, ""c""\nd"\r\n\r\ne,f')).toEqual([
      { line: 1, cells: ['a', 'b, "c"\nd'] },
      { line: 4, cells: ['e', 'f'] },
    ]);
  });

  it.each([',', ';', '\t'])('nhận dấu phân cách %j', (d) => {
    const text = [HEADER.replaceAll(',', d), ['Hỏi, gì?', 'A', 'B', '', '', '2', '10'].map((c) => `"${c}"`).join(d)];
    const result = importQuestions(text.join('\r\n'));
    expect(result.questions[0]).toMatchObject({ text: 'Hỏi, gì?', timeLimit: 10 });
    expect(correctText(result)).toBe('B');
  });

  it('đọc UTF-8 có BOM và UTF-16, từ chối bảng mã cũ', () => {
    expect(decodeCsv(new TextEncoder().encode('﻿hỏi'))).toBe('hỏi');
    const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from('hỏi', 'utf16le')]);
    expect(decodeCsv(utf16)).toBe('hỏi');
    expect(() => decodeCsv(new Uint8Array([0x68, 0xd2, 0x69]))).toThrow('CSV UTF-8');
  });

  it('báo ngoặc kép không đóng', () => {
    expect(() => parseCsv('a,"b')).toThrow('không đóng');
  });
});

describe('nhập câu hỏi', () => {
  it('nhập được chính file mẫu', () => {
    const result = importQuestions(templateCsv());
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => q.kind)).toEqual(['choice', 'boolean']);
    expect(result.questions.flatMap(questionProblems)).toEqual([]);
    expect(correctText(result)).toBe('Hà Nội');
    expect(correctText(result, 1)).toBe('Đúng');
  });

  it('nhận tiêu đề tiếng Anh nằm dưới vài dòng hướng dẫn, có cột số thứ tự', () => {
    const result = importQuestions(
      [
        ',Quiz template,,,,,,',
        ',Add questions below,,,,,,',
        ',Question - max 120 characters,Answer 1 - max 75 characters,Answer 2,Answer 3,Answer 4,Time limit (sec),Correct answer(s)',
        '1,2 + 2?,3,4,,,30,2',
        '2,,,,,,,',
      ].join('\n'),
    );
    expect(result.errors).toEqual([]);
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0]?.timeLimit).toBe(30);
    expect(correctText(result)).toBe('4');
  });

  it.each([
    ['3', 'C'],
    ['c', 'C'],
    ['C', 'C'],
  ])('đáp án đúng ghi là %s', (value, expected) => {
    expect(correctText(load(`Hỏi,A,B,C,D,${value},`))).toBe(expected);
  });

  it('đáp án đúng ghi bằng chữ, và bỏ qua ô đáp án trống ở giữa', () => {
    expect(correctText(load('Hỏi,Huế,,Hà Nội,,hà nội,'))).toBe('Hà Nội');
    expect(correctText(load('Hỏi,Huế,,Hà Nội,,3,'))).toBe('Hà Nội');
  });

  it('nhận ra câu đúng/sai, kể cả khi ghi Sai trước', () => {
    const result = load('Hỏi,Sai,Đúng,,,1,');
    expect(result.questions[0]?.options.map((o) => o.text)).toEqual(['Đúng', 'Sai']);
    expect(correctText(result)).toBe('Sai');
  });

  it('thời gian trống là 20 giây, số 0 là không giới hạn', () => {
    const { questions } = load('Hỏi,A,B,,,1,', 'Hỏi,A,B,,,1,0', 'Hỏi,A,B,,,1,15 giây');
    expect(questions.map((q) => q.timeLimit)).toEqual([20, null, 15]);
  });

  it('đọc hệ số điểm, và coi là 1 khi trống hoặc không có cột', () => {
    const rows = ['2', 'x3', '3X', '×2', '', '5', '1.5'].map((m) => `Hỏi,A,B,1,${m}`);
    const result = importQuestions(['Câu hỏi,Đáp án 1,Đáp án 2,Đáp án đúng,Hệ số', ...rows].join('\n'));
    expect(result.questions.map((q) => q.multiplier)).toEqual([2, 3, 3, 2, 1]);
    expect(result.errors.map((e) => e.message)).toEqual([
      expect.stringContaining('Hệ số "5"'),
      expect.stringContaining('Hệ số "1.5"'),
    ]);
    expect(load('Hỏi,A,B,,,1,').questions[0]?.multiplier).toBe(1);
  });

  it('nhập dòng đúng và báo từng dòng sai kèm số dòng', () => {
    const { questions, errors } = load(
      'Được,A,B,,,1,20',
      ',A,B,,,1,20',
      'Hỏi,A,,,,1,20',
      'Hỏi,A,B,,,,20',
      'Hỏi,A,B,,,4,20',
      'Hỏi,A,B,C,,"1,2",20',
      'Hỏi,A,a,,,1,20',
      'Hỏi,A,B,,,1,3',
      `${'x'.repeat(201)},A,B,,,1,20`,
    );
    expect(questions).toHaveLength(1);
    expect(errors.map((e) => [e.line, e.message])).toEqual([
      [3, expect.stringContaining('Thiếu nội dung')],
      [4, expect.stringContaining('ít nhất 2 đáp án')],
      [5, expect.stringContaining('Chưa ghi đáp án đúng')],
      [6, expect.stringContaining('còn trống')],
      [7, expect.stringContaining('một đáp án đúng')],
      [8, expect.stringContaining('giống nhau')],
      [9, expect.stringContaining('từ 5 đến 240')],
      [10, expect.stringContaining('dài quá 200')],
    ]);
  });

  it('báo rõ khi thiếu tiêu đề hoặc không có câu nào', () => {
    expect(() => importQuestions('a,b\nc,d')).toThrow('dòng tiêu đề');
    expect(() => importQuestions('')).toThrow('dòng tiêu đề');
    expect(() => load()).toThrow('chưa có câu hỏi');
  });
});

describe('xuất CSV', () => {
  it('chặn công thức Excel và giữ nguyên khi đọc lại', () => {
    const text = toCsv([['=HYPERLINK("x")', '+1', 'a"b', -5], ['@x', 'bình thường', 'a;b', 0]]);
    expect(text.startsWith('﻿')).toBe(true);
    expect(parseCsv(text).map((r) => r.cells)).toEqual([
      [`'=HYPERLINK("x")`, `'+1`, 'a"b', '-5'],
      [`'@x`, 'bình thường', 'a;b', '0'],
    ]);
  });
});
