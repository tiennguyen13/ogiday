<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import type { Question, Quiz } from '../../shared/game.ts';
  import { newId, newQuestion, QUESTIONS_MAX, TITLE_MAX, unfinishedCount } from '../../shared/quiz.ts';
  import ActionsMenu from '../ui/ActionsMenu.svelte';
  import Button from '../ui/Button.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import Field from '../ui/Field.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import { api } from './api.ts';
  import { QuizDraft, readQuizDraft, waitForQuizSave } from './draft.svelte.ts';
  import Preview from './Preview.svelte';
  import QuestionForm from './QuestionForm.svelte';
  import QuestionList from './QuestionList.svelte';
  import type { HostRoom } from './room.svelte.ts';
  import { router } from './route.svelte.ts';

  let { id, room }: { id: string; room: HostRoom } = $props();

  let draft = $state.raw<QuizDraft>();
  let loadError = $state('');
  let selectedId = $state('');
  let preview = $state<Preview>();
  let form = $state<QuestionForm>();
  let listTitle = $state<HTMLHeadingElement>();
  let discardDialog = $state<ConfirmDialog>();
  let copying = $state(false);
  let copyError = $state('');
  let disposed = false;
  let undo = $state.raw<string[]>([]);
  let redo = $state.raw<string[]>([]);
  let lastEdit = '';

  function editorContent({ quiz }: QuizDraft): string {
    return JSON.stringify({ title: quiz.title, questions: quiz.questions });
  }

  async function load(quizId: string) {
    await waitForQuizSave(quizId);
    if (disposed) return;
    const result = await api.quiz(quizId);
    if (disposed) return;
    if (!result.ok) {
      const recovered = result.status === 404 ? readQuizDraft(quizId) : undefined;
      if (!recovered) {
        loadError = result.error;
        return;
      }
      draft = new QuizDraft(recovered, true);
    } else {
      draft = new QuizDraft(result.data);
    }
    selectedId = draft.quiz.questions[0]?.id ?? '';
    undo = [];
    redo = [];
    lastEdit = editorContent(draft);
  }
  // Dashboard dựng lại component khi đổi bộ, nên chỉ cần tải một lần.
  // svelte-ignore state_referenced_locally
  load(id);

  $effect(() => draft?.watch());
  $effect(() => {
    if (!draft) return;
    const content = editorContent(draft);
    if (content === lastEdit) return;
    untrack(() => {
      undo = [...undo.slice(-29), lastEdit];
      redo = [];
      lastEdit = content;
    });
  });

  function restoreEdit(direction: 'undo' | 'redo') {
    if (!draft) return;
    const history = direction === 'undo' ? undo : redo;
    const content = history.at(-1);
    if (content === undefined) return;
    if (direction === 'undo') {
      undo = undo.slice(0, -1);
      redo = [...redo, lastEdit];
    } else {
      redo = redo.slice(0, -1);
      undo = [...undo, lastEdit];
    }
    lastEdit = content;
    const { title, questions } = JSON.parse(content) as Quiz;
    draft.quiz.title = title;
    draft.quiz.questions = questions;
    if (!questions.some((q) => q.id === selectedId)) selectedId = questions[0]?.id ?? '';
  }
  onDestroy(() => {
    disposed = true;
    draft?.close();
  });

  const questions = $derived(draft?.quiz.questions ?? []);
  const index = $derived(questions.findIndex((q) => q.id === selectedId));
  const selected = $derived(questions[index]);

  async function insert(question: Question, at: number) {
    draft?.quiz.questions.splice(at, 0, question);
    selectedId = question.id;
    await tick();
    form?.focus();
  }

  function duplicate() {
    if (!selected) return;
    const copy = $state.snapshot(selected);
    const ids = new Map(copy.options.map((o) => [o.id, newId()]));
    void insert(
      {
        ...copy,
        id: newId(),
        options: copy.options.map((o) => ({ ...o, id: ids.get(o.id) ?? newId() })),
        correctId: ids.get(copy.correctId) ?? '',
      },
      index + 1,
    );
  }

  async function remove() {
    if (!draft || !selected) return;
    const next = questions[index + 1] ?? questions[index - 1];
    draft.quiz.questions.splice(index, 1);
    selectedId = next?.id ?? '';
    await tick();
    if (next) form?.focus();
    else listTitle?.focus();
  }

  const unfinished = $derived(unfinishedCount(questions));
  /** Lý do không mở được phòng. Tự ẩn khi số câu chưa xong thay đổi. */
  let refused = $state.raw<{ error: string; unfinished: number }>();

  async function play() {
    refused = undefined;
    if (!(await draft?.flush()) || disposed) return;
    const opened = await room.send({ type: 'create', quizId: id });
    if (!opened) refused = { error: room.error, unfinished };
  }

  async function saveCopy() {
    const current = draft;
    if (!current || copying) return;
    copying = true;
    copyError = '';
    const snapshot = current.snapshot();
    const suffix = ' (bản sao)';
    const title = snapshot.title.slice(0, TITLE_MAX - suffix.length) + suffix;
    const result = await api.createQuiz({ ...snapshot, title });
    copying = false;
    if (!result.ok) {
      copyError = result.error;
      return;
    }
    if (disposed) return;
    if (JSON.stringify(current.snapshot()) === JSON.stringify(snapshot)) current.discard();
    router.openQuiz(result.data.id);
  }

  function discardDraft() {
    if (copying) return;
    draft?.discard();
    draft = undefined;
    copyError = '';
    void load(id);
  }

  const STATUS = { saved: 'Đã lưu', saving: 'Đang lưu…', failed: 'Chưa lưu được', conflict: 'Không lưu được' };
</script>

<svelte:window onbeforeunload={(e) => draft?.dirty && e.preventDefault()} />

{#if loadError}
  <h1 {@attach focusOnMount}>Không mở được bộ câu hỏi</h1>
  <p>{loadError} <a href="#/">Về danh sách</a></p>
{:else if draft}
  {const { quiz } = $derived(draft)}
  <div class="head editor-toolbar">
    <h1 class="sr-only" {@attach focusOnMount}>Soạn bộ câu hỏi</h1>
    <div class="title">
      <Field label="Tên bộ câu hỏi" error="">
        {#snippet children({ id: inputId })}
          <input
            id={inputId}
            name="title"
            bind:value={quiz.title}
            maxlength={TITLE_MAX}
            autocomplete="off"
          />
        {/snippet}
      </Field>
    </div>
    <div class="actions">
      <span class="save-status" role="status">{STATUS[draft.status]}</span>
      <Button variant="plain" class="compact" disabled={!undo.length} onclick={() => restoreEdit('undo')}>Hoàn tác</Button>
      <Button variant="plain" class="compact" disabled={!redo.length} onclick={() => restoreEdit('redo')}>Làm lại</Button>
      <Button disabled={!room.online} onclick={play}>Mở phòng</Button>
    </div>
  </div>
  <p class="error" role="alert">
    {#if copyError || draft.error}{copyError || draft.error}{:else if refused?.unfinished === unfinished}{refused.error}{/if}
  </p>
  {#if draft.status === 'conflict'}
    <div class="actions draft-actions">
      <Button disabled={copying} onclick={saveCopy}>Lưu thành bộ mới</Button>
      <Button variant="plain" disabled={copying} onclick={() => discardDialog?.open()}>Bỏ bản nháp</Button>
    </div>
    <ConfirmDialog
      bind:this={discardDialog}
      title="Bỏ bản nháp?"
      message="Thay đổi chưa lưu trong tab này sẽ bị xóa."
      action="Bỏ bản nháp"
      onconfirm={discardDraft}
    />
  {/if}

  <div class="columns">
    <section class="list" aria-labelledby="list-title">
      <h2 id="list-title" tabindex="-1" bind:this={listTitle}>{questions.length} câu</h2>
      <QuestionList bind:questions={draft.quiz.questions} bind:selectedId />
      <Button
        disabled={questions.length >= QUESTIONS_MAX}
        onclick={() => insert(newQuestion(), questions.length)}>Thêm câu</Button
      >
    </section>

    {#if selected}
      {const current = $derived(selected)}
      <section class="form" aria-labelledby="form-title">
        <div class="form-head">
          <h2 id="form-title">Câu {index + 1}</h2>
          <div class="actions">
            <Button variant="plain" onclick={() => preview?.open()}>Xem trước</Button>
            <ActionsMenu label="Thao tác với câu hỏi">
              {#snippet children(close)}
                <Button variant="plain" disabled={questions.length >= QUESTIONS_MAX} onclick={() => {
                  close();
                  duplicate();
                }}>Nhân bản</Button>
                <Button variant="plain" onclick={() => {
                  close();
                  void remove();
                }}>Xóa câu</Button>
              {/snippet}
            </ActionsMenu>
          </div>
        </div>
        <!-- Form sửa thẳng vào câu đang chọn, nên không cần gán lại. -->
        {#key selected.id}
          <QuestionForm bind:this={form} bind:question={() => current, () => undefined} />
        {/key}
      </section>
      <Preview bind:this={preview} question={selected} number={index + 1} />
    {:else}
      <p>Bấm “Thêm câu” để bắt đầu soạn.</p>
    {/if}
  </div>
{/if}

<style>
  .head,
  .form-head,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .head,
  .form-head {
    justify-content: space-between;
  }
  .title {
    flex: 1 1 18rem;
  }
  .title :global(.field > p:empty) {
    display: none;
  }
  @media (width >= 60rem) and (height >= 40rem) {
    :global(html:has(.editor-toolbar)) {
      scroll-padding-block-start: 8rem;
    }
  }
  .head {
    padding-block: var(--space-3);
    background: var(--paper);

    @media (width >= 60rem) and (height >= 40rem) {
      position: sticky;
      inset-block-start: 0;
      z-index: 2;
      box-shadow: 0 1px var(--surface-muted);
    }
  }
  .save-status {
    padding: var(--space-1) var(--space-3);
    border-radius: 99rem;
    background: var(--surface-muted);
    font-size: var(--text-s);
    font-weight: 600;
  }
  .actions :global(.compact) {
    padding-inline: var(--space-3);
    font-size: var(--text-s);
  }
  .error {
    margin-block-end: var(--space-4);
    color: var(--wrong);
    font-weight: 600;
  }
  .draft-actions {
    margin-block-end: var(--space-4);
  }
  .columns {
    display: grid;
    gap: var(--space-8);
    align-items: start;

    @media (width >= 60rem) {
      grid-template-columns: minmax(0, 22rem) minmax(0, 1fr);
    }
  }
  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
  }
  .form {
    padding: clamp(var(--space-4), 3vw, var(--space-6));
    border: var(--border-soft);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface-raised);
    box-shadow: var(--shadow-soft);
  }
  h2 {
    font-size: var(--text-l);
  }
</style>
