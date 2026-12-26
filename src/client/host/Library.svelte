<script lang="ts">
  import type { QuizSummary, StoredQuiz } from '../../shared/quiz.ts';
  import ActionsMenu from '../ui/ActionsMenu.svelte';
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
  let query = $state('');
  let sort = $state<'recent' | 'title'>('recent');
  const visible = $derived.by(() => {
    const search = query.trim().normalize('NFC').toLocaleLowerCase('vi');
    const matches = (quizzes ?? []).filter((quiz) => quiz.title.normalize('NFC').toLocaleLowerCase('vi').includes(search));
    return sort === 'title' ? matches.sort((a, b) => a.title.localeCompare(b.title, 'vi')) : matches;
  });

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
  <div class="filters">
    <label>Tìm bộ câu hỏi <input type="search" bind:value={query} /></label>
    <label>Sắp xếp
      <select bind:value={sort}>
        <option value="recent">Sửa gần đây</option>
        <option value="title">Theo tên</option>
      </select>
    </label>
  </div>
  {#if !visible.length}<p role="status">Không tìm thấy bộ câu hỏi phù hợp.</p>{/if}
  <ul>
    {#each visible as quiz (quiz.id)}
      {const ready = $derived(quiz.questionCount > 0 && quiz.unfinishedCount === 0)}
      <li>
        <div class="info">
          <h2><a href="#/bo/{quiz.id}">{quiz.title}</a></h2>
          <p class="meta">
            <span class={['status', ready && 'ready']}>{ready ? 'Sẵn sàng' : 'Bản nháp'}</span>
            <span>{quiz.questionCount} câu · Sửa {formatDate(quiz.updatedAt)}</span>
            {#if quiz.unfinishedCount}
              <strong class="warn">Còn {quiz.unfinishedCount} câu chưa xong</strong>
            {/if}
          </p>
        </div>
        <div class="actions">
          <ActionsMenu label="Thao tác với {quiz.title}">
            {#snippet children(close)}
              <Button variant="plain" aria-label="Nhân bản {quiz.title}" onclick={() => {
                close();
                void change(api.copyQuiz(quiz.id));
              }}>Nhân bản</Button>
              <Button variant="plain" aria-label="Xóa {quiz.title}" onclick={() => {
                close();
                deleting = quiz;
                confirm.open();
              }}>Xóa</Button>
            {/snippet}
          </ActionsMenu>
          {#if ready}
            <Button
              aria-label="Mở phòng với {quiz.title}"
              disabled={!room.online}
              onclick={() => play(quiz.id)}>Mở phòng</Button
            >
          {:else}
            <a class="draft-action" href="#/bo/{quiz.id}" aria-label="Soạn tiếp {quiz.title}">Soạn tiếp</a>
          {/if}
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
  .filters,
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .filters {
    margin-block-start: var(--space-6);
  }
  .filters label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-s);
    font-weight: 600;
  }
  input {
    min-block-size: 3rem;
    max-inline-size: 100%;
    padding-inline: var(--space-3);
    border: var(--border-soft);
    border-radius: var(--radius);
    background: var(--surface);
    color: inherit;
    font: inherit;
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
    border: var(--border-soft);
    border-radius: var(--radius);
    background: var(--surface-raised);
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
  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    margin-block-start: var(--space-1);
    color: var(--ink-soft);
    font-size: var(--text-s);
  }
  .status {
    padding: var(--space-1) var(--space-2);
    border-radius: 99rem;
    background: var(--surface-muted);
    color: var(--ink);
    font-weight: 600;
  }
  .ready {
    background: color-mix(in oklab, var(--mint), var(--surface) 65%);
  }
  .draft-action {
    display: inline-grid;
    place-items: center;
    min-block-size: 3rem;
    padding-inline: var(--space-6);
    border: var(--border-soft);
    border-radius: var(--radius);
    text-decoration: none;
    font-weight: 600;

    &:hover {
      background: var(--paper);
    }
  }
  .warn {
    color: var(--wrong);
  }
</style>
