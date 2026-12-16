import type { Quiz } from '../../shared/game.ts';

/** Host thêm vào thư viện khi chưa có bộ câu hỏi nào. */
export const sampleQuiz: Quiz = {
  title: 'Khởi động',
  questions: [
    choice('q1', 'Hành tinh nào gần Mặt Trời nhất?', ['Sao Kim', 'Sao Thủy', 'Sao Hỏa', 'Trái Đất'], 1),
    boolean('q2', 'Bạch tuộc có ba trái tim.', true),
    choice('q3', 'Ký hiệu hóa học Au là nguyên tố nào?', ['Bạc', 'Đồng', 'Nhôm', 'Vàng'], 3),
    choice('q4', 'Vịnh Hạ Long thuộc tỉnh nào?', ['Quảng Ninh', 'Khánh Hòa', 'Cà Mau', 'Nghệ An'], 0),
    boolean('q5', 'Âm thanh truyền được trong chân không.', false),
  ],
};

function choice(id: string, text: string, answers: string[], correct: number): Quiz['questions'][number] {
  const options = answers.map((answer, i) => ({ id: `${id}-${i}`, text: answer }));
  return { id, kind: 'choice', text, options, correctId: `${id}-${correct}`, timeLimit: 20, multiplier: 1, image: null };
}

function boolean(id: string, text: string, correct: boolean): Quiz['questions'][number] {
  return {
    id,
    kind: 'boolean',
    text,
    options: [
      { id: `${id}-true`, text: 'Đúng' },
      { id: `${id}-false`, text: 'Sai' },
    ],
    correctId: `${id}-${correct}`,
    timeLimit: 15,
    multiplier: 1,
    image: null,
  };
}
