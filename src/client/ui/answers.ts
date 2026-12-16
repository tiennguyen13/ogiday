/** Thứ tự cố định: đáp án thứ n luôn có cùng màu và hình. */
export const ANSWERS = [
  { color: 'coral', shape: 'Ngọn lửa' },
  { color: 'sun', shape: 'Mặt trời' },
  { color: 'mint', shape: 'Chiếc lá' },
  { color: 'sky', shape: 'Giọt nước' },
] as const;

export type AnswerColor = (typeof ANSWERS)[number]['color'];
