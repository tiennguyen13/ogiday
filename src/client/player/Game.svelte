<script lang="ts">
  import type { PlayerView } from '../../shared/game.ts';
  import { answerColor } from '../ui/answers.ts';
  import AnswerTile from '../ui/AnswerTile.svelte';
  import Button from '../ui/Button.svelte';
  import Countdown from '../ui/Countdown.svelte';
  import Finale from './Finale.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import Multiplier from '../ui/Multiplier.svelte';
  import type { PlayerSession } from './session.svelte.ts';

  let { session, view }: { session: PlayerSession; view: PlayerView } = $props();

  const number = new Intl.NumberFormat('vi');
  const verdict = $derived(
    view.result?.correct ? 'Trúng phóc!' : view.answeredId ? 'Trật lất!' : 'Chưa kịp chốt!',
  );
  const isLast = $derived(view.questionNumber === view.questionCount);
</script>

{#snippet picture()}
  {#if view.question?.image}
    <img src="/media/{view.question.image.id}.webp" alt={view.question.image.alt} />
  {/if}
{/snippet}

{#snippet countdown()}
  {#if view.endsAt !== null && view.duration !== null}
    <div class="countdown"><Countdown endsAt={view.endsAt} seconds={view.duration} /></div>
  {/if}
{/snippet}

<main>
  <header>
    <span class="name">{view.name}</span>
    {#if view.questionNumber > 0}
      <span>{number.format(view.score)} điểm</span>
    {/if}
  </header>

  <!-- Dựng lại khi đổi màn hình để tiêu đề mới nhận focus. -->
  {#key view.step}
    {#if view.phase === 'lobby'}
      <section class="center">
        <h1 {@attach focusOnMount}>Vào phòng rồi!</h1>
        <p>Tìm tên bạn trên màn hình chung và chờ chủ phòng bắt đầu.</p>
      </section>
    {:else if view.phase === 'intro' && view.question}
      <section class="center">
        <p class="eyebrow">Câu {view.questionNumber}/{view.questionCount} · Ô gì đây…</p>
        <Multiplier value={view.question.multiplier} />
        <h1 {@attach focusOnMount}>{view.question.text}</h1>
        {@render picture()}
        {@render countdown()}
      </section>
    {:else if view.phase === 'answering' && view.question}
      {@const { question } = view}
      <section class="answering">
        {#if question.multiplier > 1}<p><Multiplier value={question.multiplier} /></p>{/if}
        <h1 class="question" {@attach focusOnMount}>{question.text}</h1>
        {@render picture()}
        {@render countdown()}
        <div class="answers" role="group" aria-label="Đáp án">
          {#each question.options as option, i (option.id)}
            <AnswerTile
              color={answerColor(question.kind, i)}
              label={option.text}
              aria-pressed={session.chosenId === option.id}
              disabled={session.chosenId !== null && session.chosenId !== option.id}
              onclick={() => session.answer(option.id)}
            />
          {/each}
        </div>
        <p class="status" role="status">
          <!-- Chỉ báo "Đã chốt" khi server đã nhận, không phải ngay lúc chạm. -->
          {#if session.notice}{session.notice}
          {:else if view.answeredId}Đã chốt! Chờ mọi người…
          {:else if session.chosenId && !session.online}Sẽ gửi đáp án ngay khi có mạng.
          {:else if session.chosenId && session.unconfirmed}Chưa gửi được, đang tự gửi lại…
          {:else if session.chosenId}Đang gửi…{/if}
        </p>
      </section>
    {:else if view.phase === 'reveal' && view.result}
      <section class="center verdict" class:correct={view.result.correct}>
        <span class="mark" aria-hidden="true">{view.result.correct ? '✓' : '✕'}</span>
        <h1 {@attach focusOnMount}>{verdict}</h1>
        {#if view.result.correct}
          <p class="big">+{number.format(view.result.points)} điểm</p>
        {:else}
          <p>Đáp án đúng: <strong>{view.result.correctText}</strong></p>
        {/if}
        <p>{isLast ? 'Chờ kết quả chung cuộc…' : 'Chờ câu tiếp theo…'}</p>
      </section>
    {:else if view.phase === 'podium'}
      <section class="center"><Finale {view} /></section>
    {:else if view.phase === 'ended'}
      <section class="center">
        <p class="eyebrow">Trận đã kết thúc</p>
        <h1 {@attach focusOnMount}>Hạng {view.rank}/{view.playerCount}</h1>
        <p class="big">{number.format(view.score)} điểm</p>
        <Button onclick={() => session.leaveEnded()}>Vào phòng khác</Button>
      </section>
    {:else}
      <section class="center">
        <p class="eyebrow">Sau câu {view.questionNumber}/{view.questionCount}</p>
        <h1 {@attach focusOnMount}>Hạng {view.rank}/{view.playerCount}</h1>
        <p class="big">{number.format(view.score)} điểm</p>
        <p>Chờ câu tiếp theo…</p>
      </section>
    {/if}
  {/key}
</main>

<style>
  main {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: var(--space-4);
  }
  header {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
    font-weight: 600;
  }
  .name {
    min-inline-size: 0;
  }
  .center {
    display: grid;
    align-content: center;
    justify-items: start;
    gap: var(--space-4);
  }
  .answering {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .question {
    font-size: var(--text-l);
  }
  /* Ô đáp án chiếm phần dưới màn hình, trong tầm ngón cái. */
  .answers {
    flex: 1;
    display: grid;
    grid-auto-rows: minmax(5rem, 1fr);
    gap: var(--space-4);
  }
  img {
    inline-size: 100%;
    block-size: 22dvh;
    object-fit: contain;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .countdown {
    justify-self: stretch;
  }
  .eyebrow {
    font-weight: 600;
    color: var(--ink-soft);
  }
  .status {
    min-block-size: 1.5em;
    font-weight: 600;
  }
  .big {
    font: 800 var(--text-xl) / 1.2 var(--font-display);
  }
  /* Màn hình thấp: thu gọn để bốn đáp án và ảnh cùng vừa mà không phải cuộn. */
  @media (height < 42rem) {
    .answering {
      gap: var(--space-2);
    }
    .answers {
      --tile-min: 3.5rem;
      --shape-size: 1.75rem;
      grid-auto-rows: minmax(3.5rem, 1fr);
      gap: var(--space-2);
    }
    img {
      block-size: 16dvh;
    }
  }
  .verdict {
    @media (prefers-reduced-motion: no-preference) {
      animation: pop 320ms cubic-bezier(0.2, 1.4, 0.4, 1);
    }
  }
  @keyframes pop {
    from {
      scale: 0.85;
      opacity: 0;
    }
  }
  .verdict {
    align-self: center;
    padding: var(--space-8) var(--space-6);
    border: var(--line);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface);

    &.correct {
      background: var(--mint);
    }
  }
  .mark {
    display: grid;
    place-items: center;
    inline-size: 4rem;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--ink);
    color: var(--paper);
    font: 800 2rem / 1 var(--font-display);
  }
</style>
