<script lang="ts">
  import type { QuizSummary, StoredQuiz } from '../../shared/quiz.ts';
  import Button from '../ui/Button.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import { formatDate } from '../ui/format.ts';
  import Poster from '../ui/Poster.svelte';
  import { api, type Result } from './api.ts';
  import ImportDialog from './ImportDialog.svelte';
  import type { HostRoom } from './room.svelte.ts';
  import { router } from './route.svelte.ts';

  let { room }: { room: HostRoom } = $props();

  let quizzes = $state.raw<QuizSummary[]>();
  let error = $state('');
  let deleting = $state.raw<QuizSummary>();
  let confirm: ConfirmDialog;
  let importer: ImportDialog;

  async function load() {
    const result = await api.quizzes();
    if (result.ok) quizzes = result.data;
    else error = result.error;
  }
  load();

  async function openNew(request: Promise<Result<StoredQuiz>>) {
    error = '';
    const result = await request;
    if (result.ok) router.openQuiz(result.data.id);
    else error = result.error;
  }

  async function play(quizId: string) {
    error = '';
    if (!(await room.send({ type: 'create', quizId }))) error = room.error;
  }

  async function change(request: Promise<Result<unknown>>) {
    error = '';
    const result = await request;
    if (!result.ok) error = result.error;
    await load();
  }
</script>

<div class="head">
  <h1 {@attach focusOnMount}>Bộ câu hỏi</h1>
  <div class="actions">
    <Button variant="plain" onclick={() => importer.open()}>Nhập từ CSV</Button>
    <Button onclick={() => openNew(api.createQuiz({ title: 'Bộ câu hỏi mới', questions: [] }))}>
      Tạo bộ câu hỏi
    </Button>
  </div>
</div>

<p class="error" role="alert">{error}</p>

{#if quizzes?.length === 0}
  <section class="empty">
    <div class="art"><Poster /></div>
    <h2>Chưa có bộ câu hỏi nào</h2>
    <p>Tự soạn, nhập từ file CSV, hoặc thử ngay với bộ mẫu 5 câu.</p>
    <Button variant="plain" onclick={() => change(api.addSample())}>Thêm bộ mẫu</Button>
  </section>
{:else if quizzes}
  <ul>
    {#each quizzes as quiz (quiz.id)}
      <li>
        <div class="info">
          <h2><a href="#/bo/{quiz.id}">{quiz.title}</a></h2>
          <p>
            {quiz.questionCount} câu · Sửa {formatDate(quiz.updatedAt)}
            {#if quiz.unfinishedCount}
              · <strong class="warn">{quiz.unfinishedCount} câu chưa xong</strong>
            {/if}
          </p>
        </div>
        <div class="actions">
          <Button
            variant="plain"
            aria-label="Nhân bản {quiz.title}"
            onclick={() => change(api.copyQuiz(quiz.id))}>Nhân bản</Button
          >
          <Button
            variant="plain"
            aria-label="Xóa {quiz.title}"
            onclick={() => {
              deleting = quiz;
              confirm.open();
            }}>Xóa</Button
          >
          <Button
            aria-label="Mở phòng với {quiz.title}"
            disabled={!room.online}
            onclick={() => play(quiz.id)}>Mở phòng</Button
          >
        </div>
      </li>
    {/each}
  </ul>
{/if}

<ImportDialog bind:this={importer} onimport={(quiz) => router.openQuiz(quiz.id)} />
<ConfirmDialog
  bind:this={confirm}
  title="Xóa bộ câu hỏi?"
  message="“{deleting?.title}” sẽ bị xóa hẳn. Lịch sử các trận đã chơi vẫn còn."
  action="Xóa"
  onconfirm={() => deleting && change(api.deleteQuiz(deleting.id))}
/>

<style>
  .head,
  .actions,
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .head,
  li {
    justify-content: space-between;
  }
  h1 {
    font-size: var(--text-xl);
  }
  .error {
    margin-block-start: var(--space-4);
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: var(--space-4);
    padding-block: var(--space-12);
    text-align: center;
  }
  .art {
    inline-size: min(100%, 24rem);
  }
  ul {
    display: grid;
    gap: var(--space-4);
    margin: var(--space-6) 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: var(--space-4) var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .info {
    flex: 1 1 16rem;
    min-inline-size: 0;
  }
  h2 {
    font-size: var(--text-l);
  }
  a {
    color: inherit;
    text-decoration-thickness: 0.1em;
    text-underline-offset: 0.2em;
  }
  .warn {
    color: var(--wrong);
  }
</style>
