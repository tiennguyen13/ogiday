<script lang="ts">
  import { flip } from 'svelte/animate';
  import { prefersReducedMotion } from 'svelte/motion';
  import type { HostView } from '../../shared/game.ts';
  import { serverNow } from '../ui/clock.ts';
  import CountUp from '../ui/CountUp.svelte';
  import { reducedMotion } from '../ui/motion.ts';

  let { game }: { game: HostView } = $props();

  const SETTLE_MS = 900;

  const top = $derived(game.ranking.slice(0, 5));
  /** Hiện thứ tự cũ một nhịp rồi mới đổi chỗ, để mọi người thấy ai vừa vượt lên. */
  const remaining = () => game.startedAt + SETTLE_MS - serverNow();
  const replayed = remaining() <= 0;
  // Câu đầu chưa ai có hạng cũ: không có gì để đổi chỗ, nên hiện ngay hạng thay vì dấu chấm.
  // svelte-ignore state_referenced_locally
  const firstRound = game.ranking.every((player) => player.previousRank === null);
  let settled = $state(replayed || reducedMotion() || firstRound);
  const shown = $derived(
    settled
      ? top
      : [...top].sort((a, b) => (a.previousRank ?? a.rank) - (b.previousRank ?? b.rank)),
  );

  $effect(() => {
    if (settled) return;
    const timer = setTimeout(() => (settled = true), remaining());
    return () => clearTimeout(timer);
  });
</script>

<div class="ranking">
  <h1>Bảng xếp hạng</h1>
  <ol>
    {#each shown as player (player.id)}
      {const climbed = $derived(player.previousRank === null ? 0 : player.previousRank - player.rank)}
      <li
        class={{ leader: settled && player.rank === 1 }}
        animate:flip={{ duration: prefersReducedMotion.current ? 0 : 280 }}
      >
        <span class="rank">
          <span class="sr-only">Hạng </span>{settled ? player.rank : (player.previousRank ?? '·')}
        </span>
        <span class="name">{player.name}</span>
        {#if settled && climbed > 0}
          <span class="climbed">▲ {climbed}<span class="sr-only"> bậc</span></span>
        {/if}
        <span class="score">
          <CountUp from={replayed ? player.score : player.score - player.gained} to={player.score} />
          <span class="sr-only"> điểm</span>
        </span>
      </li>
    {/each}
  </ol>
</div>

<style>
  .ranking {
    display: grid;
    align-content: center;
    gap: var(--space-8);
    inline-size: min(100%, 64rem);
    margin-inline: auto;
  }
  ol {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-6);
    padding: var(--space-3) var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    font: 700 var(--text-xl) / 1.3 var(--font-display);
  }
  .leader {
    background: var(--sun);
  }
  .rank {
    min-inline-size: 1.2em;
  }
  .name {
    flex: 1;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .climbed {
    padding: 0.1em 0.6em;
    border-radius: 99rem;
    background: var(--ink);
    color: var(--paper);
    font-size: var(--text-l);
    white-space: nowrap;
  }
  .score {
    font-variant-numeric: tabular-nums;
  }
</style>
