<script lang="ts">
  import type { HostState, Phase } from '../../shared/game.ts';
  import Button from '../ui/Button.svelte';
  import { lightDismiss } from '../ui/light-dismiss.ts';
  import Lobby from './Lobby.svelte';
  import Question from './Question.svelte';
  import Ranking from './Ranking.svelte';
  import type { HostRoom } from './room.svelte.ts';

  let { room, state }: { room: HostRoom; state: HostState } = $props();

  const game = $derived(state.game);
  const isLast = $derived(game.questionNumber === game.questionCount);
  let dialog: HTMLDialogElement;

  const action = $derived(
    (
      {
        lobby: 'Bắt đầu',
        intro: 'Hiện đáp án ngay',
        answering: 'Kết thúc câu này',
        reveal: isLast ? 'Công bố kết quả' : 'Xem bảng xếp hạng',
        leaderboard: 'Câu tiếp theo',
        podium: 'Đóng phòng',
        ended: 'Đóng phòng',
      } satisfies Record<Phase, string>
    )[game.phase],
  );

  const announcement = $derived(
    {
      lobby: `Phòng chờ, mã PIN ${[...state.pin].join(' ')}`,
      intro: `Câu ${game.questionNumber}: ${game.question?.text}`,
      answering: 'Bắt đầu trả lời',
      reveal: `Đáp án đúng: ${game.question?.options.find((o) => o.id === game.reveal?.correctId)?.text}`,
      leaderboard: `Bảng xếp hạng. Dẫn đầu: ${game.ranking[0]?.name}`,
      podium: `Kết quả chung cuộc. Hạng nhất: ${game.ranking[0]?.name}`,
      ended: 'Trận đã kết thúc',
    }[game.phase],
  );
</script>

<div class="stage">
  <!-- Focus ở lại nút chính để host bấm tiếp được; nội dung mới được đọc qua đây. -->
  <p class="sr-only" role="status">{announcement}</p>

  <main>
    {#if game.phase === 'lobby'}
      <Lobby {room} {state} />
    {:else if game.question}
      <Question {game} question={game.question} />
    {:else}
      <Ranking {game} />
    {/if}
  </main>

  <footer>
    <div class="info">
      <span>PIN <strong>{state.pin}</strong></span>
      {#if game.phase !== 'lobby'}<span>Câu {game.questionNumber}/{game.questionCount}</span>{/if}
      {#if !room.online}<span class="error" role="alert">Mất kết nối, đang nối lại…</span>{/if}
      {#if room.error}<span class="error" role="alert">{room.error}</span>{/if}
    </div>
    <div class="actions">
      {#if game.phase !== 'podium'}
        <Button
          variant="plain"
          aria-pressed={game.locked}
          onclick={() => room.send({ type: 'lock', locked: !game.locked })}
        >
          {game.locked ? 'Đang khóa phòng' : 'Khóa phòng'}
        </Button>
        <Button variant="plain" onclick={() => dialog.showModal()}>Kết thúc trận</Button>
      {/if}
      <Button
        disabled={!room.online}
        onclick={() => room.send({ type: 'advance', step: game.step })}
      >
        {action}
      </Button>
    </div>
  </footer>
</div>

<dialog bind:this={dialog} closedby="any" aria-labelledby="end-title" {@attach lightDismiss}>
  <h2 id="end-title">Kết thúc trận?</h2>
  <p>Mọi người sẽ rời phòng và không chơi tiếp trận này được.</p>
  <div class="actions">
    <Button variant="plain" onclick={() => dialog.close()}>Chơi tiếp</Button>
    <Button
      onclick={() => {
        dialog.close();
        room.send({ type: 'end' });
      }}
    >
      Kết thúc trận
    </Button>
  </div>
</dialog>

<style>
  .stage {
    display: grid;
    grid-template-rows: 1fr auto;
    min-block-size: 100dvh;
  }
  main {
    display: grid;
    padding: clamp(var(--space-4), 3vw, var(--space-12));
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-4) clamp(var(--space-4), 3vw, var(--space-12));
    border-block-start: var(--line);
    background: var(--surface);
  }
  .info,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .error {
    color: var(--wrong);
    font-weight: 600;
  }
  dialog {
    max-inline-size: min(32rem, calc(100% - var(--space-8)));
    padding: var(--space-8);
    border: var(--line);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface);
    color: inherit;

    &::backdrop {
      background: color-mix(in oklab, var(--ink), transparent 40%);
    }
    & .actions {
      margin-block-start: var(--space-6);
      justify-content: end;
    }
    & p {
      margin-block-start: var(--space-3);
    }
  }
</style>
