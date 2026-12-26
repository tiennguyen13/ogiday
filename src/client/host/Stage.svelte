<script lang="ts">
  import type { HostState, Phase } from '../../shared/game.ts';
  import Button from '../ui/Button.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import { serverNow } from '../ui/clock.ts';
  import IconButton from '../ui/IconButton.svelte';
  import Seconds from '../ui/Seconds.svelte';
  import Lobby from './Lobby.svelte';
  import Podium from './Podium.svelte';
  import Question from './Question.svelte';
  import Ranking from './Ranking.svelte';
  import type { HostRoom } from './room.svelte.ts';
  import { fullscreen, keepAwake } from './screen.svelte.ts';
  import Settings from './Settings.svelte';
  import { sound, type Cue } from './sound.svelte.ts';

  let { room, state }: { room: HostRoom; state: HostState } = $props();

  const game = $derived(state.game);
  const isLast = $derived(game.questionNumber === game.questionCount);
  let endDialog: ConfirmDialog;
  let settingsDialog: Settings;
  let endRoomId: string;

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

  $effect(keepAwake);

  // --- Âm thanh ---

  const PHASE_CUES: Partial<Record<Phase, Cue>> = {
    intro: 'question',
    reveal: 'reveal',
    leaderboard: 'leaderboard',
  };
  // Tách riêng để chỉ chạy lại khi đổi giai đoạn hoặc số người, không phải mỗi lần có dữ liệu mới.
  const phase = $derived(game.phase);
  const endsAt = $derived(game.endsAt);
  const playerCount = $derived(game.players.length);
  let lastPhase: Phase | undefined;
  let lastCount = 0;

  $effect(() => {
    const cue = PHASE_CUES[phase];
    // Bỏ qua lần đầu, vì đó là lúc vừa mở hoặc tải lại trang.
    if (lastPhase && lastPhase !== phase && cue) sound.play(cue);
    lastPhase = phase;
  });

  $effect(() => {
    if (phase === 'lobby' && playerCount > lastCount) sound.play('join');
    lastCount = playerCount;
  });

  $effect(() => {
    if (endsAt === null || (phase !== 'intro' && phase !== 'answering')) return;
    const from = phase === 'intro' ? 3 : 5;
    let last = Infinity;
    const timer = setInterval(() => {
      const left = Math.ceil((endsAt - serverNow()) / 1000);
      if (left === last) return;
      last = left;
      if (left > 0 && left <= from) sound.play('tick');
    }, 100);
    return () => clearInterval(timer);
  });

  const multiplier = $derived(game.question?.multiplier ?? 1);
  const announcement = $derived(
    {
      lobby: `Phòng chờ, mã PIN ${[...state.pin].join(' ')}`,
      intro: `Câu ${game.questionNumber}${multiplier > 1 ? `, nhân ${multiplier} điểm` : ''}: ${game.question?.text}`,
      answering: 'Bắt đầu trả lời',
      reveal: `Đáp án đúng: ${game.question?.options.find((o) => o.id === game.reveal?.correctId)?.text}`,
      leaderboard: `Bảng xếp hạng. Dẫn đầu: ${game.ranking[0]?.name}`,
      // Podium tự đọc tên người thắng đúng lúc công bố.
      podium: 'Kết quả chung cuộc',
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
    {:else if game.phase === 'leaderboard'}
      <Ranking {game} />
    {:else if game.phase === 'podium'}
      <Podium {game} />
    {/if}
  </main>

  <footer>
    <div class="info">
      <IconButton
        label={sound.muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
        onclick={() => sound.toggle()}
      >
        <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" fill="currentColor" />
        {#if sound.muted}<path d="m16 9.5 5 5m0-5-5 5" />{:else}<path
            d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"
          />{/if}
      </IconButton>
      {#if fullscreen.supported}
        <IconButton
          label={fullscreen.active ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          onclick={() => fullscreen.toggle()}
        >
          {#if fullscreen.active}<path d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5" />{:else}<path
              d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"
            />{/if}
        </IconButton>
      {/if}
      <span>PIN <strong>{state.pin}</strong></span>
      {#if game.phase !== 'lobby' && !game.question}<span>Câu {game.questionNumber}/{game.questionCount}</span>{/if}
      {#if !room.online}<span class="error" role="alert">Mất kết nối, đang nối lại…</span>{/if}
      {#if room.error}<span class="error" role="alert">{room.error}</span>{/if}
      {#if state.unsavedRounds > 0}
        <span class="error" role="alert">
          Chưa lưu được {state.unsavedRounds} câu vào lịch sử. Trận vẫn chơi bình thường, server sẽ thử lưu lại.
        </span>
      {/if}
    </div>
    <div class="actions">
      {#if game.phase === 'lobby'}
        <Button variant="plain" onclick={() => settingsDialog.open()}>Cài đặt</Button>
      {:else if auto}
        <Button
          variant="plain"
          onclick={() => room.send({ type: 'pause', roomId: state.roomId, step: game.step, paused: !paused })}
        >
          {paused ? 'Tiếp tục tự chuyển' : 'Tạm dừng'}
        </Button>
      {/if}
      {#if game.phase !== 'podium'}
        <Button
          variant="plain"
          aria-pressed={game.locked}
          onclick={() => room.send({ type: 'lock', roomId: state.roomId, locked: !game.locked })}
        >
          {game.locked ? 'Đang khóa phòng' : 'Khóa phòng'}
        </Button>
        <Button variant="plain" class="end-action" onclick={() => {
          endRoomId = state.roomId;
          endDialog.open();
        }}>Kết thúc trận</Button>
      {/if}
      <Button
        disabled={!room.online}
        onclick={() => room.send({ type: 'advance', roomId: state.roomId, step: game.step })}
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
  onsave={(settings) => room.send({ type: 'settings', roomId: state.roomId, settings })}
/>

<ConfirmDialog
  bind:this={endDialog}
  title="Kết thúc trận?"
  message="Mọi người sẽ rời phòng và không chơi tiếp trận này được."
  action="Kết thúc trận"
  cancel="Chơi tiếp"
  onconfirm={() => room.send({ type: 'end', roomId: endRoomId })}
/>

<style>
  .stage {
    display: grid;
    grid-template-rows: 1fr auto;
    min-block-size: 100dvh;
  }
  main {
    display: grid;
    padding: clamp(var(--space-4), 3dvh, var(--space-12)) clamp(var(--space-4), 3vw, var(--space-12));
  }
  footer {
    /* Nút điều khiển luôn trong tầm với, kể cả khi nội dung dài hơn màn hình. */
    position: sticky;
    inset-block-end: 0;
    z-index: 1;

    /* Màn hình rất thấp hoặc đang zoom lớn: không dính đáy, để khỏi che câu hỏi. */
    @media (height < 30rem) {
      position: static;
    }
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
  .actions :global(.end-action:not(:hover, :focus-visible, :active)) {
    border-color: transparent;
    background: transparent;
    color: var(--ink-soft);
  }
  .error {
    color: var(--wrong);
    font-weight: 600;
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
