<script lang="ts">
  import type { HostView, PublicQuestion } from '../../shared/game.ts';
  import { answerColor } from '../ui/answers.ts';
  import Countdown from '../ui/Countdown.svelte';
  import Multiplier from '../ui/Multiplier.svelte';
  import Shape from '../ui/Shape.svelte';

  type Props = {
    game: HostView;
    question: PublicQuestion;
    /** Cấp tiêu đề, để bản xem trước nằm đúng trong trang soạn. */
    level?: 'h1' | 'h4';
  };
  let { game, question, level = 'h1' }: Props = $props();

  // Chữ dài thì thu nhỏ, để câu hỏi và đáp án cùng nằm gọn trên màn hình chiếu.
  const longText = $derived(question.text.length > 70);
  const longOptions = $derived(question.options.some((o) => o.text.length > 28));
</script>

<div class="question">
  <header>
    <p class="eyebrow">
      Câu {game.questionNumber}{#if level === 'h1'}/{game.questionCount}{/if}
      <Multiplier value={question.multiplier} />
    </p>
    <svelte:element this={level} class={['title', longText && 'long']}>{question.text}</svelte:element>
  </header>

  {#if level === 'h1'}
    <div class="progress">
      {#if game.phase === 'intro' || game.phase === 'answering'}
        {#if game.endsAt !== null && game.duration !== null}
          <Countdown endsAt={game.endsAt} seconds={game.duration} />
        {:else}
          <p>Không giới hạn giờ</p>
        {/if}
      {/if}
      {#if game.phase === 'intro'}
        <p class="progress-label preparing">Chuẩn bị</p>
      {:else}
        <p class="progress-label"><strong>{game.answeredCount}/{game.players.length}</strong> đã chốt</p>
      {/if}
    </div>
  {/if}

  <div class={['body', question.image && 'with-image']}>
    {#if question.image}
      <img
        src="/media/{question.image.id}.webp"
        alt={question.image.decorative ? '' : question.image.alt}
      />
    {/if}
    {#if question.options.length > 0}
      <ul class={{ long: longOptions }}>
        {#each question.options as option, i (option.id)}
          {const color = $derived(answerColor(question.kind, i))}
          {const correct = $derived(game.reveal?.correctId === option.id)}
          <li
            class={[color, game.reveal && (correct ? 'correct' : 'wrong')]}
          >
            <span class="shape"><Shape {color} /></span>
            <span class="text">{option.text}</span>
            {#if game.reveal}
              <span class="count">
                {#if correct}<span class="tag">✓ Đúng</span>{/if}
                {game.reveal.counts[option.id] ?? 0}<span class="sr-only">&nbsp;người chọn</span>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  .question {
    display: grid;
    align-content: start;
    padding-block-start: clamp(0rem, 3dvh, 2.5rem);
    /* Co theo chiều cao, vì laptop và máy chiếu rộng nhưng thấp. */
    gap: clamp(var(--space-3), 3.5dvh, var(--space-12));
  }
  header {
    display: grid;
    gap: var(--space-3);
    font-size: var(--text-l);
    font-weight: 600;
  }
  .eyebrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    min-block-size: 2em;
  }
  .title {
    margin: 0;
    font: 800 clamp(1.75rem, 7dvh, var(--text-2xl)) / 1.12 var(--font-display);
    letter-spacing: -0.02em;
    text-wrap: balance;

    &.long {
      font-size: clamp(1.25rem, 4dvh, var(--text-xl));
    }
  }
  .progress {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    column-gap: clamp(var(--space-2), 2vw, var(--space-8));
    min-block-size: var(--text-xl);
    font-size: var(--text-l);
  }
  .progress-label {
    grid-column: 2;
    grid-row: 1;
  }
  .preparing {
    color: var(--ink-soft);
  }
  .body {
    display: grid;
    gap: var(--space-6);

    @media (width >= 60rem) {
      &.with-image {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: center;
      }
      &.with-image ul {
        grid-template-columns: 1fr;
      }
      &.with-image li {
        min-block-size: clamp(3.25rem, 9dvh, 6rem);
        padding-block: var(--space-1);
      }
      &.with-image ul {
        gap: clamp(var(--space-2), 2dvh, var(--space-4));
      }
    }
  }
  img {
    inline-size: 100%;
    block-size: clamp(12rem, 46dvh, 36rem);
    object-fit: contain;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, max(18rem, 40%)), 1fr));
    gap: var(--space-6);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-block-size: clamp(5.5rem, 14dvh, 9rem);
    padding: var(--space-4) var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--tile);
    box-shadow: var(--lift) var(--lift) 0 var(--ink);
    font: 700 clamp(1.25rem, 4.5dvh, var(--text-xl)) / 1.2 var(--font-display);

    &.wrong {
      --tile: var(--surface);
      border-style: dashed;
      box-shadow: none;
    }
    &.correct {
      outline: 0.3rem solid var(--ink);
      outline-offset: 0.2rem;
    }
  }
  .long li {
    font-size: clamp(1.125rem, 2.8dvh, 2rem);
  }
  .text {
    flex: 1;
    min-inline-size: 0;
  }
  .shape {
    flex: none;
    font-size: 1.4em;
  }
  .count {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-variant-numeric: tabular-nums;
  }
  .tag {
    padding: var(--space-1) var(--space-3);
    border-radius: 99rem;
    background: var(--ink);
    color: var(--paper);
    font-size: var(--text-l);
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
