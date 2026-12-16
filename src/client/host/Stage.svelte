<script lang="ts">
  import type { HostState, Phase } from '../../shared/game.ts';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Seconds from '../ui/Seconds.svelte';
  import Lobby from './Lobby.svelte';
  import Question from './Question.svelte';
  import Ranking from './Ranking.svelte';
  import type { HostRoom } from './room.svelte.ts';
  import Settings from './Settings.svelte';

  let { room, state }: { room: HostRoom; state: HostState } = $props();

  const game = $derived(state.game);
  const isLast = $derived(game.questionNumber === game.questionCount);
  let endDialog: Dialog;
  let settingsDialog: Settings;

  /** Màn hình đang tự chuyển, hoặc sẽ tự chuyển nếu không bị tạm dừng. */
  const auto = $derived(
    game.settings.autoAdvance && (game.phase === 'reveal' || game.phase === 'leaderboard'),
  );
  const paused = $derived(auto && game.endsAt === null);

  const action = $derived(
    (
      {
        lobby: 'Bắt đầu',
        intro: 'Bỏ qua đếm ngược',
        answering: 'Kết thúc câu này',
        reveal: isLast
          ? 'Công bố kết quả'
          : game.settings.showLeaderboard
            ? 'Xem bảng xếp hạng'
            : 'Câu tiếp theo',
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
      {#if game.phase === 'lobby'}
        <Button variant="plain" onclick={() => settingsDialog.open()}>Cài đặt</Button>
      {:else if auto}
        <Button
          variant="plain"
          onclick={() => room.send({ type: 'pause', step: game.step, paused: !paused })}
        >
          {paused ? 'Tiếp tục tự chuyển' : 'Tạm dừng'}
        </Button>
      {/if}
      {#if game.phase !== 'podium'}
        <Button
          variant="plain"
          aria-pressed={game.locked}
          onclick={() => room.send({ type: 'lock', locked: !game.locked })}
        >
          {game.locked ? 'Đang khóa phòng' : 'Khóa phòng'}
        </Button>
        <Button variant="plain" onclick={() => endDialog.open()}>Kết thúc trận</Button>
      {/if}
      <Button
        disabled={!room.online}
        onclick={() => room.send({ type: 'advance', step: game.step })}
      >
        {action}{#if auto && game.endsAt !== null}<span class="seconds" aria-hidden="true"
            ><Seconds endsAt={game.endsAt} /></span
          >{/if}
      </Button>
    </div>
  </footer>
</div>

<Settings
  bind:this={settingsDialog}
  settings={game.settings}
  error={room.error}
  onsave={(settings) => room.send({ type: 'settings', settings })}
/>

<Dialog bind:this={endDialog} title="Kết thúc trận?">
  <p>Mọi người sẽ rời phòng và không chơi tiếp trận này được.</p>
  <div class="actions end">
    <Button variant="plain" onclick={() => endDialog.close()}>Chơi tiếp</Button>
    <Button
      onclick={() => {
        endDialog.close();
        room.send({ type: 'end' });
      }}
    >
      Kết thúc trận
    </Button>
  </div>
</Dialog>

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
  .end {
    justify-content: end;
  }
  .seconds {
    display: inline-block;
    min-inline-size: 1.6em;
    margin-inline-start: var(--space-2);
    padding-inline: var(--space-2);
    border-radius: 99rem;
    background: var(--ink);
    color: var(--paper);
    font-variant-numeric: tabular-nums;
  }
</style>
