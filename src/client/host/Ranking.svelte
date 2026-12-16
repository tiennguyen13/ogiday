<script lang="ts">
  import type { HostView } from '../../shared/game.ts';

  let { game }: { game: HostView } = $props();

  const number = new Intl.NumberFormat('vi');
  const final = $derived(game.phase === 'podium');
  const shown = $derived(game.ranking.slice(0, final ? 3 : 5));
</script>

<div class="ranking">
  <h1>{final ? 'Lên bục nào!' : 'Bảng xếp hạng'}</h1>
  <ol class:final>
    {#each shown as player (player.id)}
      <li class="rank-{player.rank}">
        <span class="rank"><span class="sr-only">Hạng </span>{player.rank}</span>
        <span class="name">{player.name}</span>
        <span class="score">{number.format(player.score)}<span class="sr-only"> điểm</span></span>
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
  .final li {
    padding-block: var(--space-6);
    box-shadow: var(--lift) var(--lift) 0 var(--ink);
  }
  .rank-1 {
    background: var(--sun);
  }
  .final .rank-2 {
    background: var(--sky);
  }
  .final .rank-3 {
    background: var(--coral);
  }
  .rank {
    min-inline-size: 1.2em;
  }
  .name {
    flex: 1;
    min-inline-size: 0;
  }
  .score {
    font-variant-numeric: tabular-nums;
  }
</style>
