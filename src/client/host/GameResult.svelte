<script lang="ts">
  import type { GameDetail } from '../../shared/history.ts';
  import Button from '../ui/Button.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import { formatDate, formatNumber, formatPercent, playedText } from '../ui/format.ts';
  import Multiplier from '../ui/Multiplier.svelte';
  import { api } from './api.ts';

  let { id }: { id: string } = $props();

  let game = $state.raw<GameDetail>();
  let error = $state('');
  let confirm: ConfirmDialog;

  async function load(gameId: string) {
    const result = await api.game(gameId);
    if (result.ok) game = result.data;
    else error = result.error;
  }
  // Dashboard dựng lại component khi đổi trận, nên chỉ cần tải một lần.
  // svelte-ignore state_referenced_locally
  load(id);

  async function remove() {
    const result = await api.deleteGame(id);
    if (result.ok) location.hash = '/lich-su';
    else error = result.error;
  }

  const report = $derived.by(() => {
    const players = (game?.players ?? []).map((player) => ({
      ...player,
      byQuestion: new Map(player.answers.map((answer) => [answer.questionIndex, answer])),
    }));
    const byQuestion = Map.groupBy(players.flatMap((player) => player.answers), (answer) => answer.questionIndex);
    const stats = (game?.questions ?? []).map((question, i) => {
      // Người vào muộn không có mặt ở các câu trước, nên không tính vào tỉ lệ.
      const answers = byQuestion.get(i) ?? [];
      const right = answers.filter((a) => a.correct).length;
      return {
        question,
        rate: answers.length ? right / answers.length : 0,
        skipped: answers.filter((a) => a.optionId === null).length,
        counts: question.options.map((o) => answers.filter((a) => a.optionId === o.id).length),
        total: answers.length,
      };
    });
    return { players, stats };
  });
</script>

{#if error && !game}
  <h1 {@attach focusOnMount}>Không mở được trận này</h1>
{/if}
<p class="error" role="alert">{error}</p>

{#if game}
  <div class="head">
    <div>
      <h1 {@attach focusOnMount}>{game.title}</h1>
      <p>{formatDate(game.startedAt)} · {game.playerCount} người chơi · {playedText(game)}</p>
    </div>
    <div class="actions">
      <a href="/api/host/games/{game.id}/results.csv" download>Tải CSV</a>
      <Button variant="plain" onclick={() => confirm.open()}>Xóa trận</Button>
    </div>
  </div>

  <!-- tabindex để cuộn được bằng bàn phím. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="scroll" role="region" aria-labelledby="players" tabindex="0">
    <table>
      <caption id="players">Xếp hạng và đáp án từng người</caption>
      <thead>
        <tr>
          <th scope="col">Hạng</th>
          <th scope="col">Tên</th>
          <th scope="col">Điểm</th>
          <th scope="col">Đúng</th>
          {#each game.questions as q, i (q.id)}
            <th scope="col">Câu {i + 1}{q.multiplier > 1 ? ` (×${q.multiplier})` : ''}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each report.players as player (player.id)}
          <tr>
            <td>{player.rank}</td>
            <th scope="row">{player.name}</th>
            <td>{formatNumber(player.score)}</td>
            <td>{player.answers.filter((a) => a.correct).length}/{game.questions.length}</td>
            {#each game.questions as q, i (q.id)}
              {const answer = $derived(player.byQuestion.get(i))}
              {const picked = $derived(q.options.find((o) => o.id === answer?.optionId)?.text)}
              <td class={{ right: answer?.correct }}>
                {#if picked}
                  {answer?.correct ? '✓' : '✕'}<span class="sr-only">&nbsp;{answer?.correct ? 'Đúng' : 'Sai'}:</span>
                  {picked}
                {:else}
                  <span class="soft">{answer ? 'Không trả lời' : 'Vắng'}</span>
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <h2>Từng câu</h2>
  <ol>
    {#each report.stats as { question, rate, skipped, counts, total }, i (question.id)}
      <li>
        <h3>{i + 1}. {question.text}</h3>
        <p class="rate">
          <strong>{formatPercent(rate)} trả lời đúng</strong>
          <Multiplier value={question.multiplier} small />
        </p>
        <ul>
          {#each question.options as option, o (option.id)}
            {const correct = $derived(option.id === question.correctId)}
            <li class={{ correct }}>
              <span>{correct ? '✓ ' : ''}{option.text}</span>
              <span class="track" aria-hidden="true">
                <span class="bar" style:scale="{(counts[o] ?? 0) / (total || 1)} 1"></span>
              </span>
              <span class="count">{counts[o]}<span class="sr-only">&nbsp;người chọn</span></span>
            </li>
          {/each}
        </ul>
        {#if skipped}<p class="soft">{skipped} người không trả lời</p>{/if}
      </li>
    {/each}
  </ol>
{/if}

<ConfirmDialog
  bind:this={confirm}
  title="Xóa trận này?"
  message="Tên, điểm và đáp án của mọi người trong trận sẽ bị xóa hẳn."
  action="Xóa trận"
  onconfirm={remove}
/>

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
  .rate,
  .head,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .head {
    justify-content: space-between;
    margin-block-end: var(--space-6);
  }
  h1 {
    font-size: var(--text-xl);
  }
  .actions a {
    display: inline-flex;
    align-items: center;
    min-block-size: 3rem;
  }
  .scroll {
    /* Giữ chữ ẩn (.sr-only) bên trong khung cuộn, nếu không chúng làm tràn cả trang. */
    position: relative;
    overflow: auto;
    max-block-size: 80dvh;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  table {
    inline-size: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  caption {
    padding: var(--space-4);
    font: 800 var(--text-l) / 1.2 var(--font-display);
    text-align: start;
  }
  :is(th, td) {
    padding: var(--space-3) var(--space-4);
    border-block-start: 0.1rem solid var(--ink);
    background: var(--surface);
    text-align: start;
    white-space: nowrap;
  }
  thead th {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    background: var(--paper);
  }
  tbody th {
    position: sticky;
    inset-inline-start: 0;
    min-inline-size: clamp(7rem, 16vw, 13rem);
    max-inline-size: clamp(7rem, 22vw, 16rem);
    white-space: normal;
    overflow-wrap: anywhere;
  }
  /* Hạng, điểm, số câu đúng chỉ rộng vừa đủ; phần dư dành cho các cột câu hỏi. */
  :is(th, td):is(:nth-child(1), :nth-child(3), :nth-child(4)) {
    inline-size: 1%;
  }
  .right {
    background: color-mix(in oklab, var(--mint), var(--surface) 55%);
  }
  .soft {
    color: var(--ink-soft);
  }
  h2 {
    margin-block: var(--space-8) var(--space-4);
    font-size: var(--text-xl);
  }
  h3 {
    font-size: var(--text-l);
  }
  ol,
  ul {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  ul {
    gap: var(--space-2);
  }
  ol > li {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  ul > li {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 5fr) 2rem;
    align-items: center;
    gap: var(--space-4);

    &.correct {
      font-weight: 600;
    }
    /* Màn hình hẹp: đáp án nằm trên, thanh nằm dưới. */
    @media (width < 40rem) {
      grid-template-columns: minmax(0, 1fr) 2rem;
      row-gap: var(--space-1);

      & > :first-child {
        grid-column: 1 / -1;
      }
    }
  }
  .track {
    block-size: 1.25rem;
    border: 0.1rem solid var(--ink);
    border-radius: 99rem;
    background: var(--paper);
    overflow: clip;
  }
  .bar {
    display: block;
    block-size: 100%;
    background: var(--ink-soft);
    transform-origin: left;

    .correct & {
      background: var(--mint);
    }
  }
  .count {
    text-align: end;
  }
</style>
