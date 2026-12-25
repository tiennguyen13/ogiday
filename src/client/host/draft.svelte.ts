import { untrack } from 'svelte';
import type { Quiz } from '../../shared/game.ts';
import type { StoredQuiz } from '../../shared/quiz.ts';
import { api } from './api.ts';

const DELAY_MS = 600;
// Bản lưu dự phòng chỉ được đọc khi mở editor, không cần theo dõi thay đổi.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const checkpoints = new Map<string, string>();
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const saving = new Map<string, Promise<void>>();
const draftKey = (id: string) => `ogiday.draft.${id}`;

type SaveAttempt = { revision: number; content: string };
type Checkpoint = StoredQuiz & { pending?: SaveAttempt };

export async function waitForQuizSave(id: string): Promise<void> {
  while (saving.has(id)) await saving.get(id);
}

export function readQuizDraft(id: string): Checkpoint | undefined {
  try {
    const content = checkpoints.get(id) ?? sessionStorage.getItem(draftKey(id));
    if (!content) return;
    const draft = JSON.parse(content) as Partial<Checkpoint> | null;
    if (
      draft?.id === id &&
      typeof draft.title === 'string' &&
      Array.isArray(draft.questions) &&
      Number.isInteger(draft.revision)
    ) return draft as Checkpoint;
  } catch {
    // Storage có thể bị chặn hoặc chứa dữ liệu của phiên bản khác.
  }
}

function writeCheckpoint(id: string, content: string | null): void {
  if (content === null) checkpoints.delete(id);
  else checkpoints.set(id, content);
  try {
    if (content === null) sessionStorage.removeItem(draftKey(id));
    else sessionStorage.setItem(draftKey(id), content);
  } catch {
    // Bản trong RAM vẫn dùng được khi điều hướng trong tab này.
  }
}

/** Bộ câu hỏi đang soạn, tự lưu sau khi ngừng gõ. Mỗi lúc chỉ có một lần lưu đang chạy. */
export class QuizDraft {
  quiz = $state<StoredQuiz>() as StoredQuiz;
  status = $state<'saved' | 'saving' | 'failed' | 'conflict'>('saved');
  error = $state('');
  #saved: string;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | undefined;
  #closed = false;
  #discarded = false;
  #pending: SaveAttempt | undefined;

  constructor(quiz: StoredQuiz, missing = false) {
    this.quiz = quiz;
    this.#saved = missing ? '' : this.#content();
    const recovered = readQuizDraft(quiz.id);
    if (!recovered) return;
    const { pending, ...local } = recovered;
    this.quiz = local;
    const desired = this.#content();
    const couldStillChange = pending?.revision === quiz.revision && pending.content !== desired;
    if (desired === this.#saved && !couldStillChange) {
      this.quiz = quiz;
      writeCheckpoint(quiz.id, null);
    } else if (!missing && pending && pending.revision + 1 === quiz.revision && pending.content === this.#saved) {
      this.quiz.revision = quiz.revision;
    } else if (missing || recovered.revision !== quiz.revision || couldStillChange) {
      this.#pending = pending;
      this.status = 'conflict';
      this.error = missing
        ? 'Bộ câu hỏi đã bị xóa. Bạn vẫn có thể lưu bản nháp thành bộ mới.'
        : couldStillChange
          ? 'Lần lưu trước chưa được xác nhận. Bạn có thể lưu bản nháp thành bộ mới.'
          : 'Bộ này vừa được sửa ở tab khác. Bạn có thể lưu bản nháp thành bộ mới.';
    }
  }

  /** Đọc toàn bộ nội dung, nên khi gọi trong `$effect` thì mọi thay đổi đều được theo dõi. */
  #content(): string {
    const { title, questions } = this.quiz;
    return JSON.stringify({ title: title.trim() || 'Chưa đặt tên', questions });
  }

  get dirty(): boolean {
    return this.#needsSave(this.#content());
  }

  #needsSave(content: string): boolean {
    return content !== this.#saved || (this.#pending !== undefined && this.#pending.content !== content);
  }

  #schedule(delay: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), delay);
  }

  /** Gọi trong `$effect`. Chỉ theo dõi nội dung: theo dõi cả `status` thì lỗi sẽ kích hoạt lưu lại ngay. */
  watch(): void {
    const content = this.#content();
    untrack(() => {
      this.#checkpoint(content);
      if (this.status === 'conflict' || (!this.#needsSave(content) && this.status === 'saved')) return;
      this.status = 'saving';
      this.#schedule(DELAY_MS);
    });
  }

  /** Lưu ngay. Trả về true nếu mọi thứ đã nằm trên server. */
  async flush(): Promise<boolean> {
    return this.#flush(false);
  }

  /** `final`: lần lưu cuối khi rời editor, vẫn chạy sau khi đã đóng. */
  async #flush(final: boolean): Promise<boolean> {
    clearTimeout(this.#timer);
    while (this.#running) await this.#running;
    if (this.#closed && !final) return !this.dirty;
    // Lần trước chưa rõ server đã nhận chưa (mất mạng, trang đang tải lại). Gửi tiếp với revision
    // cũ sẽ bị 409 và xóa mất thông tin đó; để bước phục hồi từ checkpoint quyết định.
    if (final && this.#pending) return false;
    if (!this.dirty) {
      // Đã hoàn tác về đúng bản trên server.
      if (this.status !== 'conflict') this.status = 'saved';
      return true;
    }
    if (this.status === 'conflict') return false;
    const id = this.quiz.id;
    this.#running = this.#save().finally(() => {
      this.#running = undefined;
      saving.delete(id);
    });
    saving.set(id, this.#running);
    await this.#running;
    return !this.dirty;
  }

  snapshot(): Quiz {
    return JSON.parse(this.#content()) as Quiz;
  }

  /**
   * Rời editor. Nếu đang có lần lưu chờ phản hồi thì chờ nó xong rồi lưu nốt bản cuối, để thư viện
   * và trận đấu dùng đúng nội dung mà không cần mở lại editor. Lần lưu này vẫn nằm trong `saving`,
   * nên editor mở lại sẽ đợi nó.
   */
  close(): void {
    if (this.#closed) return;
    this.#checkpoint();
    clearTimeout(this.#timer);
    this.#closed = true;
    void this.#flush(true);
  }

  discard(): void {
    this.#closed = true;
    this.#discarded = true;
    clearTimeout(this.#timer);
    writeCheckpoint(this.quiz.id, null);
  }

  #checkpoint(content = this.#content()): void {
    if (this.#discarded) return;
    const { id, revision } = this.quiz;
    const checkpoint = this.#needsSave(content)
      ? JSON.stringify({ id, revision, ...JSON.parse(content), pending: this.#pending })
      : null;
    writeCheckpoint(id, checkpoint);
  }

  async #save(): Promise<void> {
    const content = this.#content();
    const { id, revision } = this.quiz;
    this.status = 'saving';
    this.#pending = { revision, content };
    this.#checkpoint(content);
    const result = await api.saveQuiz({ id, revision, ...JSON.parse(content) });
    if (result.ok) {
      this.#pending = undefined;
      this.#saved = content;
      this.quiz.revision = result.data.revision;
      this.error = '';
      this.#checkpoint();
      // Nếu có gõ thêm trong lúc lưu thì hẹn giờ đã được đặt lại, giữ trạng thái đang lưu.
      this.status = this.dirty ? 'saving' : 'saved';
      return;
    }
    this.error = result.error;
    this.status = result.status === 409 || result.status === 404 ? 'conflict' : 'failed';
    // Sau lỗi mạng hoặc xung đột, bản cũ trong RAM không còn xác nhận được trạng thái server.
    if (result.status === 0 || result.status >= 500 || this.status === 'conflict') this.#saved = '';
    if (result.status !== 0 && result.status < 500) this.#pending = undefined;
    this.#checkpoint();
    if (!this.#closed && (result.status === 0 || result.status === 429 || result.status >= 500)) this.#schedule(5000);
  }
}
