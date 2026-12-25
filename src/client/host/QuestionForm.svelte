<script lang="ts">
  import { MULTIPLIERS } from '../../shared/game.ts';
  import type { Option, Question, QuestionKind } from '../../shared/game.ts';
  import {
    ANSWER_MAX,
    booleanOptions,
    newId,
    newQuestion,
    OPTIONS_MAX,
    OPTIONS_MIN,
    QUESTION_MAX,
    questionProblems,
  } from '../../shared/quiz.ts';
  import { answerColor } from '../ui/answers.ts';
  import Shape from '../ui/Shape.svelte';
  import ImageField from './ImageField.svelte';

  let { question = $bindable() }: { question: Question } = $props();

  const TIMES = [5, 10, 15, 20, 30, 45, 60, 90, 120];
  const id = $props.id();
  let text: HTMLTextAreaElement;
  /** Giữ đáp án đã gõ khi thử đổi loại câu rồi đổi lại. */
  const stash: Partial<Record<QuestionKind, { options: Option[]; correctId: string }>> = {};

  const problems = $derived(questionProblems(question));
  // File CSV có thể mang tới số giây không có trong danh sách.
  const times = $derived(
    question.timeLimit === null || TIMES.includes(question.timeLimit)
      ? TIMES
      : [...TIMES, question.timeLimit].sort((a, b) => a - b),
  );

  export const focus = () => text.focus();

  function setKind(kind: QuestionKind) {
    if (kind === question.kind) return;
    const { options, correctId } = $state.snapshot(question);
    stash[question.kind] = { options, correctId };
    const previous = stash[kind];
    question.kind = kind;
    question.options =
      previous?.options ?? (kind === 'boolean' ? booleanOptions() : newQuestion().options);
    question.correctId = previous?.correctId ?? '';
  }

  function removeOption(index: number) {
    const [removed] = question.options.splice(index, 1);
    if (removed?.id === question.correctId) question.correctId = '';
  }
</script>

<form onsubmit={(e) => e.preventDefault()}>
  <div class="problems" role="status">
    {#if problems.length}
      <strong>Còn thiếu:</strong> {problems.join(' ')}
    {:else}
      <strong>✓ Câu này đã xong</strong>
    {/if}
  </div>

  <div class="field">
    <label for="{id}-text">Câu hỏi</label>
    <textarea
      id="{id}-text"
      name="question"
      bind:this={text}
      bind:value={question.text}
      maxlength={QUESTION_MAX}
      rows="2"
    ></textarea>
  </div>

  <div class="rules">
    <div class="field">
      <label for="{id}-time">Thời gian trả lời</label>
      <select id="{id}-time" bind:value={question.timeLimit}>
        {#each times as seconds (seconds)}<option value={seconds}>{seconds} giây</option>{/each}
        <option value={null}>Không giới hạn</option>
      </select>
    </div>
    <fieldset>
      <legend>Điểm</legend>
      <div class="row">
        {#each MULTIPLIERS as value (value)}
          <label class="chip">
            <input type="radio" name="{id}-multiplier" {value} bind:group={question.multiplier} />
            {value === 1 ? 'Bình thường' : `Nhân ${value}`}
          </label>
        {/each}
      </div>
    </fieldset>
  </div>

  <ImageField bind:image={question.image} />

  <fieldset>
    <legend>Loại câu</legend>
    <div class="row">
      {#each [['choice', 'Nhiều đáp án'], ['boolean', 'Đúng / Sai']] as const as [kind, label] (kind)}
        <label class="chip">
          <input
            type="radio"
            name="{id}-kind"
            checked={question.kind === kind}
            onchange={() => setKind(kind)}
          />
          {label}
        </label>
      {/each}
    </div>
  </fieldset>

  <fieldset>
    <legend>Đáp án</legend>
    <p class="hint">Chọn nút tròn bên cạnh đáp án đúng.</p>
    <div class="options">
      {#each question.options as option, i (option.id)}
        {@const color = answerColor(question.kind, i)}
        <div class="option {color}">
          <input
            type="radio"
            name="{id}-correct"
            value={option.id}
            bind:group={question.correctId}
            aria-label="Đáp án {i + 1} là đáp án đúng"
          />
          <span class="shape"><Shape {color} /></span>
          <input
            class="text"
            type="text"
            aria-label="Đáp án {i + 1}"
            bind:value={option.text}
            maxlength={ANSWER_MAX}
            readonly={question.kind === 'boolean'}
            autocomplete="off"
          />
          {#if question.kind === 'choice' && question.options.length > OPTIONS_MIN}
            <button type="button" aria-label="Bỏ đáp án {i + 1}" onclick={() => removeOption(i)}>✕</button>
          {/if}
        </div>
      {/each}
    </div>
    {#if question.kind === 'choice' && question.options.length < OPTIONS_MAX}
      <button
        type="button"
        class="add"
        onclick={() => question.options.push({ id: newId(), text: '' })}>+ Thêm đáp án</button
      >
    {/if}
  </fieldset>
</form>

<style>
  form {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-6);
  }
  .problems {
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius);
    background: var(--paper);
  }
  .field {
    display: grid;
    gap: var(--space-2);
  }
  /* Nằm ngay dưới câu hỏi để không phải cuộn qua ảnh và đáp án mới thấy. */
  .rules {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4) var(--space-8);
  }
  .field label,
  legend {
    font-weight: 600;
  }
  textarea,
  select {
    min-block-size: 3rem;
    padding: var(--space-3) var(--space-4);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    color: inherit;
    font: inherit;
  }
  textarea {
    field-sizing: content;
    font-weight: 600;
  }
  select {
    justify-self: start;
  }
  /*
   * Mũi tên gốc của trình duyệt dính sát viền phải và lệch dòng với chữ. Trình duyệt có select
   * tùy biến thì tự vẽ mũi tên và danh sách theo giao diện app; Firefox giữ ô chọn gốc.
   */
  @supports (appearance: base-select) {
    select,
    select::picker(select) {
      appearance: base-select;
    }
    select {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      /* Cao bằng các nút chọn điểm cùng hàng. */
      padding-block: 0;
      cursor: pointer;
    }
    select::picker-icon {
      color: var(--ink);
    }
    select::picker(select) {
      margin-block: var(--space-1);
      padding: var(--space-1);
      border: var(--line);
      border-radius: var(--radius);
      background: var(--surface);
      color: var(--ink);
    }
    option {
      padding: var(--space-2) var(--space-3);
      border-radius: calc(var(--radius) / 2);
      cursor: pointer;
    }
    option:hover,
    option:focus-visible {
      background: var(--paper);
    }
    option:checked {
      font-weight: 600;
    }
  }
  fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-block-end: var(--space-2);
  }
  .hint {
    margin-block-end: var(--space-3);
    color: var(--ink-soft);
    font-size: var(--text-s);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .chip {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 3rem;
    padding-inline: var(--space-4);
    border: var(--line);
    border-radius: var(--radius);
    cursor: pointer;

    &:has(:checked) {
      background: var(--sun);
      font-weight: 600;
    }
  }
  input[type='radio'] {
    inline-size: 1.5rem;
    block-size: 1.5rem;
    margin: 0;
    flex: none;
  }
  .options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: var(--space-3);
  }
  .option {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-inline-size: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--tile);

    &:has(:checked) {
      outline: 0.2rem solid var(--ink);
      outline-offset: 0.1rem;
    }
  }
  .shape {
    font-size: 1.5rem;
  }
  .text {
    flex: 1;
    min-inline-size: 0;
    min-block-size: 3rem;
    padding-inline: var(--space-3);
    border: 0.1rem solid var(--ink);
    border-radius: calc(var(--radius) / 2);
    background: var(--surface);
    color: inherit;
    font: inherit;

    &:read-only {
      border-color: transparent;
      background: none;
      font-weight: 600;
    }
  }
  .option button {
    min-inline-size: 2.5rem;
    min-block-size: 2.5rem;
    border: 0;
    border-radius: 99rem;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:hover {
      background: var(--surface);
    }
  }
  .add {
    min-block-size: 3rem;
    margin-block-start: var(--space-3);
    padding-inline: var(--space-4);
    border: 0.15rem dashed var(--ink);
    border-radius: var(--radius);
    background: none;
    color: inherit;
    font: 600 var(--text-m) / 1 var(--font-body);
    cursor: pointer;
  }
  .coral {
    --tile: var(--coral);
  }
  .sun {
    --tile: var(--sun);
  }
  .mint {
    --tile: var(--mint);
  }
  .sky {
    --tile: var(--sky);
  }
</style>
