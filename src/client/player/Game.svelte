<script lang="ts">
  import type { PlayerView } from '../../shared/game.ts';
  import { answerColor } from '../ui/answers.ts';
  import AnswerTile from '../ui/AnswerTile.svelte';
  import Button from '../ui/Button.svelte';
  import Countdown from '../ui/Countdown.svelte';
  import Finale from './Finale.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import Multiplier from '../ui/Multiplier.svelte';
  import Shape from '../ui/Shape.svelte';
  import type { PlayerSession } from './session.svelte.ts';

  let { session, view }: { session: PlayerSession; view: PlayerView } = $props();

  const number = new Intl.NumberFormat('vi');
  const verdict = $derived(
    view.result?.correct ? 'Trúng phóc!' : view.answeredId ? 'Trật lất!' : 'Chưa kịp chốt!',
  );
  const isLast = $derived(view.questionNumber === view.questionCount);
  const question = $derived(view.question);
  // Cùng ngưỡng với màn chiếu: chữ dài thì thu nhỏ để câu hỏi và đáp án vừa một màn hình.
  const longText = $derived((view.question?.text.length ?? 0) > 70);
  const longOptions = $derived(view.question?.options.some((o) => o.text.length > 28) ?? false);

  /** Bàn phím: phím 1–4 chọn đáp án theo đúng thứ tự trên màn hình. */
  function onkeydown(event: KeyboardEvent): void {
    const question = view.phase === 'answering' ? view.question : null;
    if (!question || event.defaultPrevented || event.repeat) return;
    if (event.altKey || event.ctrlKey || event.metaKey || !/^[1-9]$/.test(event.key)) return;
    // Không cướp phím khi đang gõ vào ô nhập.
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
    const option = question.options[Number(event.key) - 1];
    if (!option) return;
    event.preventDefault();
    session.answer(option.id);
  }
</script>

<svelte:window {onkeydown} />

{#snippet picture()}
  {#if view.question?.image}
    <img src="/media/{view.question.image.id}.webp" alt={view.question.image.decorative ? '' : view.question.image.alt} />
  {/if}
{/snippet}

{#snippet countdown()}
  {#if view.endsAt !== null && view.duration !== null}
    <div class="countdown"><Countdown endsAt={view.endsAt} seconds={view.duration} /></div>
  {/if}
{/snippet}

<main>
  <header>
    <span class="badge name">{view.name}</span>
    {#if view.questionNumber > 0}
      <span class="badge score">{number.format(view.score)} điểm</span>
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
      <section class="center intro">
        <p class="eyebrow">
          <span>Câu {view.questionNumber}/{view.questionCount} · Ô gì đây…</span>
          <Multiplier value={view.question.multiplier} />
        </p>
        <h1 class={['title', longText && 'long']} {@attach focusOnMount}>{view.question.text}</h1>
        {@render picture()}
        {@render countdown()}
      </section>
    {:else if view.phase === 'answering' && question}
      <section class="answering">
        {#if question.multiplier > 1}<p class="multiplier"><Multiplier value={question.multiplier} /></p>{/if}
        <h1 class={['question', longText && 'long']} {@attach focusOnMount}>{question.text}</h1>
        {@render picture()}
        <div class="answer-feedback">
          {@render countdown()}
          <p class="status" role="status">
            <!-- Chỉ báo "Đã chốt" khi server đã nhận, không phải ngay lúc chạm. -->
            {#if session.notice}{session.notice}
            {:else if view.answeredId}Đã chốt! Chờ mọi người…
            {:else if session.chosenId && !session.online}Sẽ gửi đáp án ngay khi có mạng.
            {:else if session.chosenId && session.unconfirmed}Chưa gửi được, đang tự gửi lại…
            {:else if session.chosenId}Đang gửi…{/if}
          </p>
        </div>
        <div class={['answers', longOptions && 'long']} role="group" aria-label="Đáp án">
          {#each question.options as option, i (option.id)}
            <AnswerTile
              color={answerColor(question.kind, i)}
              label={option.text}
              aria-pressed={session.chosenId === option.id}
              disabled={session.chosenId !== null && session.chosenId !== option.id}
              onclick={() => session.answer(option.id)}
              shortcut={String(i + 1)}
            />
          {/each}
        </div>
      </section>
    {:else if view.phase === 'reveal' && view.result}
      {const result = $derived(view.result)}
      <section class="reveal">
        <div class={['verdict', { correct: result.correct, wrong: !!view.answeredId && !result.correct }]}>
          <span class="mark" aria-hidden="true">{result.correct ? '✓' : '✕'}</span>
          <h1 {@attach focusOnMount}>{verdict}</h1>
          {#if result.correct}
            <p class="big">+{number.format(result.points)} điểm</p>
          {:else}
            <p class="answer">Đáp án đúng: <strong>{result.correctText}</strong></p>
          {/if}
          <p class="next">{isLast ? 'Chờ kết quả chung cuộc…' : 'Chờ câu tiếp theo…'}</p>
        </div>
        <!-- Laptop: xem lại cả câu như trên màn chiếu. Điện thoại chỉ cần thẻ kết quả ở trên. -->
        {#if question && question.options.length > 0}
          <div class="recap">
            <p class={['title', { long: longText }]}>{question.text}</p>
            <ul class={{ long: longOptions }} aria-label="Đáp án">
              {#each question.options as option, i (option.id)}
                {const color = $derived(answerColor(question.kind, i))}
                {const correct = $derived(option.id === result.correctId)}
                <li class={[color, correct ? 'correct' : 'wrong']}>
                  <span class="shape"><Shape {color} /></span>
                  <span class="text">{option.text}</span>
                  <!-- Chọn đúng thì dải kết quả ở trên đã nói rồi; chỉ đánh dấu khi chọn sai. -->
                  {#if option.id === view.answeredId && !correct}<span class="tag mine">Bạn chọn</span>{/if}
                  {#if correct}<span class="tag">✓ Đúng</span>{/if}
                </li>
              {/each}
            </ul>
          </div>
        {/if}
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
  .badge {
    padding: var(--space-1) var(--space-3);
    border: var(--border-soft);
    border-radius: 99rem;
    background: var(--surface-raised);
  }
  .score {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  /* Màn chỉ có chữ giữ cột hẹp cho dễ đọc, kể cả trên laptop. */
  .center {
    justify-self: center;
    inline-size: min(100%, 34rem);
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
    font-size: var(--text-s);
    font-weight: 600;
  }
  .answer-feedback {
    display: grid;
    gap: var(--space-1);
  }
  @container player (inline-size <= 48rem) {
    @media (height >= 30rem) {
      .answer-feedback {
        position: sticky;
        inset-block-start: env(safe-area-inset-top, 0px);
        z-index: 1;
        background: var(--paper);
      }
      .answers :global(button) {
        scroll-margin-block-start: 5rem;
      }
    }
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
  /*
   * Laptop và máy tính bảng ngang: đáp án xếp 2×2 như màn chiếu, để người chơi khớp màu và vị
   * trí với màn chung, và chuột không phải đi xa. Câu có ảnh thì ảnh bên trái, đáp án bên phải.
   */
  @container player (inline-size > 48rem) {
    header {
      font-size: var(--text-l);
    }
    .center {
      inline-size: min(100%, 44rem);
    }
    /* Cỡ chữ, khoảng cách và ô đáp án lấy đúng theo màn chiếu (host/Question.svelte). */
    .answering {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-content: center;
      gap: clamp(var(--space-3), 3.5dvh, var(--space-12)) var(--space-6);

      /* Thanh thời gian ngay dưới câu hỏi, trước ảnh và đáp án, như trên màn chiếu. */
      & > :is(.multiplier, .question, .answer-feedback) {
        grid-column: 1 / -1;
      }
      & > .multiplier,
      & > .question {
        order: -2;
      }
      & > .answer-feedback {
        order: -1;
      }
      & > img {
        grid-column: 1;
        block-size: clamp(12rem, 46dvh, 36rem);
      }
    }
    .multiplier {
      font-size: var(--text-l);
    }
    .question {
      font: 800 clamp(1.75rem, 7dvh, var(--text-2xl)) / 1.12 var(--font-display);
      letter-spacing: -0.02em;
      text-wrap: balance;

      &.long {
        font-size: clamp(1.25rem, 4dvh, var(--text-xl));
      }
    }
    .answers {
      --tile-text: clamp(1.25rem, 4.5dvh, var(--text-xl));
      --tile-min: clamp(5.5rem, 14dvh, 9rem);
      --tile-padding: var(--space-4) var(--space-6);
      --shape-size: 1.4em;
      grid-column: 1 / -1;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      grid-auto-rows: auto;
      gap: var(--space-6);

      &.long {
        --tile-text: clamp(1.125rem, 2.8dvh, 2rem);
      }
    }
    .answering:has(> img) .answers {
      --tile-min: clamp(3.25rem, 9dvh, 6rem);
      --tile-padding: var(--space-1) var(--space-6);
      grid-column: 2;
      grid-template-columns: minmax(0, 1fr);
      align-content: center;
      gap: clamp(var(--space-2), 2dvh, var(--space-4));
    }
  }
  /*
   * Animation của từng phần để câu hỏi hiện dần và đáp án vẫn bấm được ngay.
   * Chỉ giữ giá trị lúc bắt đầu (backwards), để xong rồi không đè hiệu ứng nhấn.
   * Chỉ bật trên khung rộng như màn chiếu: điện thoại giữ màn trả lời nhẹ nhất có thể.
   */
  @container player (inline-size > 48rem) {
    @media (prefers-reduced-motion: no-preference) {
      .answering > :not(.answers) {
        animation: enter 220ms ease-out backwards;
      }
      .answers > :global(button) {
        animation: rise 280ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards;

        &:nth-child(2) {
          animation-delay: 40ms;
        }
        &:nth-child(3) {
          animation-delay: 80ms;
        }
        &:nth-child(4) {
          animation-delay: 120ms;
        }
      }
    }
  }
  @keyframes enter {
    from {
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      opacity: 0;
      translate: 0 0.75rem;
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
  .reveal {
    display: grid;
    align-content: center;
    justify-items: center;
  }
  .verdict {
    display: grid;
    justify-items: start;
    gap: var(--space-4);
    inline-size: min(100%, 34rem);
    padding: var(--space-8) var(--space-6);
    border: var(--line);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface);

    &.correct {
      background: var(--mint);
    }
    &.wrong {
      background: color-mix(in oklab, var(--coral), var(--surface) 68%);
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
  .intro .eyebrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  /* Bản xem lại cả câu chỉ có trên khung rộng. */
  .recap {
    display: none;
  }

  /*
   * Màn giới thiệu và màn công bố trên khung rộng: cùng bố cục và cỡ chữ với màn chiếu
   * (host/Question.svelte). Màn công bố thêm dải kết quả của riêng người chơi ở trên.
   */
  @container player (inline-size > 48rem) {
    .title {
      margin: 0;
      font: 800 clamp(1.75rem, 7dvh, var(--text-2xl)) / 1.12 var(--font-display);
      letter-spacing: -0.02em;
      text-wrap: balance;

      &.long {
        font-size: clamp(1.25rem, 4dvh, var(--text-xl));
      }
    }
    .center.intro {
      inline-size: 100%;
      justify-items: stretch;
      gap: clamp(var(--space-3), 3.5dvh, var(--space-12));

      & .eyebrow {
        gap: var(--space-4);
        color: var(--ink);
        font-size: var(--text-l);
      }
      & img {
        block-size: clamp(12rem, 46dvh, 36rem);
      }
    }
    .reveal {
      justify-items: stretch;
      gap: clamp(var(--space-3), 3.5dvh, var(--space-8));
    }
    .verdict {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-6);
      inline-size: 100%;
      padding: var(--space-3) var(--space-6);

      & h1 {
        font-size: var(--text-xl);
      }
      & .big {
        font-size: var(--text-l);
      }
      /* Các ô bên dưới đã chỉ đáp án đúng. */
      & .answer {
        display: none;
      }
      & .next {
        margin-inline-start: auto;
        font-weight: 600;
      }
    }
    .mark {
      inline-size: 3rem;
      font-size: 1.5rem;
    }
    .recap {
      display: grid;
      gap: clamp(var(--space-3), 3.5dvh, var(--space-8));
    }
    .recap ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-6);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .recap li {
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
    .recap ul.long li {
      font-size: clamp(1.125rem, 2.8dvh, 2rem);
    }
    .recap .text {
      flex: 1;
      min-inline-size: 0;
    }
    .recap .shape {
      flex: none;
      font-size: 1.4em;
    }
    .tag {
      flex: none;
      padding: var(--space-1) var(--space-3);
      border-radius: 99rem;
      background: var(--ink);
      color: var(--paper);
      font-size: var(--text-l);
      white-space: nowrap;

      &.mine {
        border: 0.15rem solid var(--ink);
        background: var(--surface);
        color: var(--ink);
      }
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
  }
</style>
