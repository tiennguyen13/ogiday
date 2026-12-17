<script lang="ts">
  import { CsvError, decodeCsv, importQuestions, type ImportResult } from '../../shared/csv.ts';
  import { TITLE_MAX, type StoredQuiz } from '../../shared/quiz.ts';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Field from '../ui/Field.svelte';
  import FileDrop from '../ui/FileDrop.svelte';
  import { api } from './api.ts';

  let { onimport }: { onimport: (quiz: StoredQuiz) => void } = $props();

  const MAX_BYTES = 1024 * 1024;

  let dialog: Dialog;
  let result = $state.raw<ImportResult>();
  let title = $state('');
  let error = $state('');
  let busy = $state(false);

  export function open(): void {
    result = undefined;
    error = '';
    dialog.open();
  }

  async function read(file: File) {
    result = undefined;
    error = '';
    if (/\.(xlsx?|ods|numbers)$/i.test(file.name)) {
      error = 'File này chưa phải CSV. Trong Excel, chọn Lưu thành, rồi chọn loại "CSV UTF-8".';
      return;
    }
    if (file.size > MAX_BYTES) {
      error = 'File lớn quá 1 MB.';
      return;
    }
    try {
      result = importQuestions(decodeCsv(new Uint8Array(await file.arrayBuffer())));
      title = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, TITLE_MAX) || 'Bộ câu hỏi mới';
    } catch (e) {
      if (!(e instanceof CsvError)) throw e;
      error = e.message;
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!result || busy) return;
    busy = true;
    const created = await api.createQuiz({
      title: title.trim() || 'Bộ câu hỏi mới',
      questions: result.questions,
    });
    busy = false;
    if (!created.ok) {
      error = created.error;
      return;
    }
    dialog.close();
    onimport(created.data);
  }
</script>

<Dialog bind:this={dialog} title="Nhập từ CSV">
  <p>
    Mỗi dòng là một câu. Cột “Đáp án đúng” ghi số thứ tự từ 1 đến 4.
    <a href="/api/host/template.csv" download>Tải file mẫu</a>
  </p>
  <FileDrop
    label="File câu hỏi"
    hint="Chọn hoặc kéo file .csv vào đây, tối đa 1 MB."
    accept=".csv,.txt,text/csv"
    onfile={read}
  />
  <p class="error" role="alert">{error}</p>

  {#if result}
    <form onsubmit={submit}>
      <p role="status">
        <strong>Đọc được {result.questions.length} câu.</strong>
        {#if result.errors.length}{result.errors.length} dòng bị bỏ qua vì có lỗi.{/if}
      </p>
      {#if result.errors.length}
        <ul class="errors" aria-label="Dòng có lỗi">
          {#each result.errors as item (item.line)}
            <li>
              <strong>Dòng {item.line}:</strong>
              {item.message}
              {#if item.text}<span class="source">“{item.text.slice(0, 60)}”</span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if result.questions.length}
        <details>
          <summary>Xem các câu sẽ nhập</summary>
          <ol>
            {#each result.questions as q (q.id)}
              <li>{q.text}{q.multiplier > 1 ? ` (×${q.multiplier})` : ''} → <strong>{q.options.find((o) => o.id === q.correctId)?.text}</strong></li>
            {/each}
          </ol>
        </details>
        <Field label="Tên bộ câu hỏi" error="">
          {#snippet children({ id })}
            <input {id} name="title" bind:value={title} maxlength={TITLE_MAX} autocomplete="off" />
          {/snippet}
        </Field>
      {/if}
      <div class="actions">
        <Button variant="plain" onclick={() => dialog.close()}>Hủy</Button>
        {#if result.questions.length}
          <Button type="submit" disabled={busy}>Nhập {result.questions.length} câu</Button>
        {/if}
      </div>
    </form>
  {:else}
    <div class="actions">
      <Button variant="plain" onclick={() => dialog.close()}>Đóng</Button>
    </div>
  {/if}
</Dialog>

<style>
  a {
    color: inherit;
    font-weight: 600;
  }
  .error {
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
  form {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
  }
  ul,
  ol {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding-inline-start: var(--space-6);
  }
  .errors {
    color: var(--wrong);
  }
  .source {
    color: var(--ink-soft);
  }
  summary {
    padding-block: var(--space-3);
    font-weight: 600;
    cursor: pointer;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: var(--space-4);
  }
</style>
