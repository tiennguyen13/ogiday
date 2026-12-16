<script lang="ts">
  import type { HostView, PublicQuestion } from '../../shared/game.ts';
  import { answerColor } from '../ui/answers.ts';
  import Countdown from '../ui/Countdown.svelte';
  import Shape from '../ui/Shape.svelte';

  let { game, question }: { game: HostView; question: PublicQuestion } = $props();
</script>

<div class="question">
  <header>
    {#if game.phase === 'intro'}<p>Câu {game.questionNumber} · Ô gì đây…</p>{/if}
    <h1>{question.text}</h1>
  </header>

  {#if game.phase === 'intro' && game.endsAt !== null && game.duration !== null}
    <Countdown endsAt={game.endsAt} seconds={game.duration} />
  {/if}

  {#if game.phase === 'answering'}
    <div class="progress">
      {#if game.endsAt !== null && game.duration !== null}
        <Countdown endsAt={game.endsAt} seconds={game.duration} />
      {:else}
        <p>Không giới hạn giờ</p>
      {/if}
      <p><strong>{game.answeredCount}/{game.players.length}</strong> đã chốt</p>
    </div>
  {/if}

  {#if question.options.length > 0}
    <ul>
      {#each question.options as option, i (option.id)}
        {@const color = answerColor(question.kind, i)}
        {@const correct = game.reveal?.correctId === option.id}
        <li class={[color, game.reveal && (correct ? 'correct' : 'wrong')]}>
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

<style>
  .question {
    display: grid;
    align-content: center;
    gap: clamp(var(--space-6), 4vw, var(--space-12));
  }
  header {
    display: grid;
    gap: var(--space-3);
    font-size: var(--text-l);
    font-weight: 600;
  }
  .progress {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: var(--space-8);
    font-size: var(--text-l);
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
    font: 700 var(--text-xl) / 1.2 var(--font-display);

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
  .text {
    flex: 1;
    min-inline-size: 0;
  }
  .shape {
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
