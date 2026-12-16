<script lang="ts">
  import type { GameSummary } from '../../shared/history.ts';
  import { focusOnMount } from '../ui/focus.ts';
  import { formatDate } from '../ui/format.ts';
  import { api } from './api.ts';

  let games = $state.raw<GameSummary[]>();
  let error = $state('');

  async function load() {
    const result = await api.games();
    if (result.ok) games = result.data;
    else error = result.error;
  }
  load();
</script>

<h1 {@attach focusOnMount}>Lịch sử</h1>
<p class="error" role="alert">{error}</p>
{#if games?.length === 0}
  <p>Chưa có trận nào. Kết quả sẽ xuất hiện ở đây sau câu hỏi đầu tiên của trận.</p>
{:else if games}
  <ul>
    {#each games as game (game.id)}
      <li>
        <h2><a href="#/lich-su/{game.id}">{game.title}</a></h2>
        <p>
          {formatDate(game.startedAt)} · {game.playerCount} người chơi
          {#if game.endedAt === null}· Đang chơi hoặc dừng giữa chừng{/if}
        </p>
      </li>
    {/each}
  </ul>
{/if}

<style>
  h1 {
    font-size: var(--text-xl);
    margin-block-end: var(--space-6);
  }
  .error:empty {
    display: none;
  }
  .error {
    color: var(--wrong);
    font-weight: 600;
  }
  ul {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: var(--space-4) var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  h2 {
    font-size: var(--text-l);
  }
  a {
    color: inherit;
    text-underline-offset: 0.2em;
  }
</style>
