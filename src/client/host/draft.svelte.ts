import { untrack } from 'svelte';
import type { StoredQuiz } from '../../shared/quiz.ts';
import { api } from './api.ts';

const DELAY_MS = 600;

/** Bộ câu hỏi đang soạn, tự lưu sau khi ngừng gõ. Mỗi lúc chỉ có một lần lưu đang chạy. */
export class QuizDraft {
  quiz = $state<StoredQuiz>() as StoredQuiz;
  status = $state<'saved' | 'saving' | 'failed' | 'conflict'>('saved');
  error = $state('');
  #saved: string;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | undefined;

  constructor(quiz: StoredQuiz) {
    this.quiz = quiz;
    this.#saved = this.#content();
  }

  /** Đọc toàn bộ nội dung, nên khi gọi trong `$effect` thì mọi thay đổi đều được theo dõi. */
  #content(): string {
    const { title, questions } = this.quiz;
    return JSON.stringify({ title: title.trim() || 'Chưa đặt tên', questions });
  }

  get dirty(): boolean {
    return this.#content() !== this.#saved;
  }

  /** Gọi trong `$effect`. Chỉ theo dõi nội dung: theo dõi cả `status` thì lỗi sẽ kích hoạt lưu lại ngay. */
  watch(): void {
    const { dirty } = this;
    untrack(() => {
      if (this.status === 'conflict' || (!dirty && this.status === 'saved')) return;
      this.status = 'saving';
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => void this.flush(), DELAY_MS);
    });
  }

  /** Lưu ngay. Trả về true nếu mọi thứ đã nằm trên server. */
  async flush(): Promise<boolean> {
    clearTimeout(this.#timer);
    while (this.#running) await this.#running;
    if (!this.dirty) {
      // Đã hoàn tác về đúng bản trên server.
      if (this.status !== 'conflict') this.status = 'saved';
      return true;
    }
    if (this.status === 'conflict') return false;
    this.#running = this.#save();
    await this.#running;
    return !this.dirty;
  }

  async #save(): Promise<void> {
    const content = this.#content();
    const { id, revision } = this.quiz;
    this.status = 'saving';
    const result = await api.saveQuiz({ id, revision, ...JSON.parse(content) });
    this.#running = undefined;
    if (result.ok) {
      this.#saved = content;
      this.quiz.revision = result.data.revision;
      this.error = '';
      // Nếu có gõ thêm trong lúc lưu thì hẹn giờ đã được đặt lại, giữ trạng thái đang lưu.
      this.status = this.dirty ? 'saving' : 'saved';
      return;
    }
    this.error = result.error;
    this.status = result.status === 409 || result.status === 404 ? 'conflict' : 'failed';
    if (this.status === 'failed') this.#timer = setTimeout(() => void this.flush(), 5000);
  }
}
