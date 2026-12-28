<script lang="ts">
  import { tick } from 'svelte';
  import { flip } from 'svelte/animate';
  import { prefersReducedMotion } from 'svelte/motion';
  import type { Question } from '../../shared/game.ts';
  import { questionProblems } from '../../shared/quiz.ts';

  type Props = { questions: Question[]; selectedId: string };
  let { questions = $bindable(), selectedId = $bindable() }: Props = $props();

  const EDGE = 64;

  let list: HTMLOListElement;
  let message = $state('');
  /** `to` là vị trí khe thả: 0 là trước câu đầu, length là sau câu cuối. */
  let drag = $state.raw<{ pointer: number; from: number; to: number; y: number } | null>(null);
  let startY = 0;
  let pointerY = 0;
  let frame = 0;

  const isMove = (from: number, to: number) => to !== from && to !== from + 1;

  async function move(from: number, to: number) {
    const [question] = questions.splice(from, 1);
    if (!question) return;
    questions.splice(to, 0, question);
    message = '';
    await tick();
    list.children[to]?.scrollIntoView({ block: 'nearest' });
    message = `Đã chuyển câu tới vị trí ${to + 1} trên ${questions.length}.`;
  }

  async function step(event: MouseEvent & { currentTarget: HTMLButtonElement }, from: number, by: number) {
    const button = event.currentTarget;
    await move(from, from + by);
    // Di chuyển node làm mất focus. Nút tới biên bị tắt thì chuyển sang nút ngược lại.
    const target = button.disabled
      ? button.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      : button;
    target?.focus({ preventScroll: true });
  }

  // --- Kéo bằng chuột hoặc ngón tay ---

  function start(event: PointerEvent & { currentTarget: HTMLElement }, from: number) {
    if (drag || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    startY = event.clientY + scrollY;
    pointerY = event.clientY;
    drag = { pointer: event.pointerId, from, to: from, y: 0 };
    document.documentElement.classList.add('dragging');
    frame = requestAnimationFrame(autoScroll);
  }

  function update() {
    if (!drag) return;
    const { from } = drag;
    let to = 0;
    [...list.children].forEach((item, i) => {
      if (i === from) return;
      const box = item.getBoundingClientRect();
      if (pointerY > box.top + box.height / 2) to = i + 1;
    });
    drag = { ...drag, to: isMove(from, to) ? to : from, y: pointerY + scrollY - startY };
  }

  function autoScroll() {
    const speed = pointerY < EDGE ? pointerY - EDGE : Math.max(0, pointerY - (innerHeight - EDGE));
    if (speed) {
      scrollBy(0, speed / 4);
      update();
    }
    frame = requestAnimationFrame(autoScroll);
  }

  function onmove(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    pointerY = event.clientY;
    update();
  }

  /** Sự kiện này có thể tới trễ, sau khi lần kéo kế tiếp đã bắt đầu. Khi đó phải bỏ qua. */
  function onlost(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) finish(false);
  }

  function finish(drop: boolean) {
    if (!drag) return;
    const { from, to } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    document.documentElement.classList.remove('dragging');
    if (drop && isMove(from, to)) void move(from, to > from ? to - 1 : to);
    else if (!drop) message = 'Đã hủy di chuyển.';
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && finish(false)} />

<p class="sr-only" role="status">{message}</p>
<ol bind:this={list}>
  {#each questions as question, i (question.id)}
    {const problems = $derived(questionProblems(question))}
    {const name = $derived(question.text.trim() || 'Câu chưa có nội dung')}
    <li
      animate:flip={{ duration: prefersReducedMotion.current ? 0 : 180 }}
      class={{
        current: question.id === selectedId,
        lifted: drag?.from === i,
        before: drag && isMove(drag.from, drag.to) && drag.to === i,
        after: drag && isMove(drag.from, drag.to) && drag.to === questions.length && i === questions.length - 1,
      }}
      style:translate={drag?.from === i ? `0 ${drag.y}px` : null}
    >
      <!-- Chỉ dành cho chuột và cảm ứng. Bàn phím dùng hai nút lên/xuống.
           Chặn mousedown để việc kéo không bôi đen chữ: gần mép trái, Safari sẽ cuộn theo
           vùng bôi đen và làm cả trang nảy ngang. -->
      <span
        class="handle"
        aria-hidden="true"
        onmousedown={(e) => e.preventDefault()}
        onpointerdown={(e) => start(e, i)}
        onpointermove={onmove}
        onpointerup={() => finish(true)}
        onpointercancel={() => finish(false)}
        onlostpointercapture={onlost}>⠿</span
      >
      <button
        type="button"
        class="pick"
        aria-current={question.id === selectedId ? 'true' : undefined}
        onclick={() => (selectedId = question.id)}
      >
        <span class="text">{i + 1}. {name}</span>
        {#if question.multiplier > 1}<span class="double">×{question.multiplier} điểm</span>{/if}
        {#if problems.length}<span class="warn">Chưa xong</span>{/if}
      </button>
      <span class="moves">
        <button
          type="button"
          aria-label="Chuyển câu {i + 1} lên"
          disabled={i === 0}
          onclick={(e) => step(e, i, -1)}>↑</button
        >
        <button
          type="button"
          aria-label="Chuyển câu {i + 1} xuống"
          disabled={i === questions.length - 1}
          onclick={(e) => step(e, i, 1)}>↓</button
        >
      </span>
    </li>
  {/each}
</ol>

<style>
  :global(.dragging, .dragging *) {
    cursor: grabbing !important;
  }
  ol {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    scroll-margin: var(--space-4);

    &.current {
      background: var(--sun);
    }
    &.lifted {
      z-index: 1;
      box-shadow: var(--lift) var(--lift) 0 var(--ink);
      pointer-events: none;
    }
    /* Vạch báo chỗ thả, nằm giữa hai câu. */
    &:is(.before, .after)::before {
      content: '';
      position: absolute;
      inset-inline: 0;
      block-size: 0.3rem;
      border-radius: 99rem;
      background: var(--ink);

      @media (forced-colors: active) {
        background: Highlight;
      }
    }
    &.before::before {
      inset-block-start: calc(var(--space-3) / -2 - 0.3rem);
    }
    &.after::before {
      inset-block-end: calc(var(--space-3) / -2 - 0.3rem);
    }
  }
  .handle {
    display: grid;
    place-items: center;
    inline-size: 2.25rem;
    align-self: stretch;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  button {
    border: 0;
    border-radius: calc(var(--radius) - 0.2rem);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:focus-visible {
      outline-offset: -0.2rem;
    }
  }
  .pick {
    display: grid;
    min-block-size: 3.5rem;
    align-content: center;
    padding: var(--space-2);
    text-align: start;
  }
  .text {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .double {
    font-size: var(--text-s);
    font-weight: 600;
  }
  .warn {
    color: var(--wrong);
    font-size: var(--text-s);
    font-weight: 600;
  }
  .current .warn {
    color: inherit;
  }
  .moves {
    display: flex;
  }
  .moves button {
    min-inline-size: 2.25rem;
    min-block-size: 3rem;

    &:hover:not(:disabled) {
      background: var(--paper);
    }
    &:disabled {
      opacity: 0.35;
      cursor: default;
    }
  }
</style>
