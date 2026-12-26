<script lang="ts">
  import { DEFAULT_SETTINGS, type HostView, type Question as QuestionData } from '../../shared/game.ts';
  import { answerColor } from '../ui/answers.ts';
  import AnswerTile from '../ui/AnswerTile.svelte';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Multiplier from '../ui/Multiplier.svelte';
  import Question from './Question.svelte';

  let { question, number }: { question: QuestionData; number: number } = $props();

  let dialog: Dialog;
  let shown = $state(false);

  export function open(): void {
    shown = true;
    dialog.open();
  }

  /** Dùng đúng component lúc chơi, với dữ liệu giả, để bản xem trước không bị lệch. */
  const game = $derived<HostView>({
    phase: 'reveal',
    step: 0,
    questionNumber: number,
    questionCount: number,
    now: 0,
    startedAt: 0,
    endsAt: null,
    duration: null,
    title: '',
    settings: DEFAULT_SETTINGS,
    locked: false,
    players: [],
    question,
    answeredCount: 0,
    reveal: { correctId: question.correctId, counts: {} },
    ranking: [],
  });
</script>

<Dialog bind:this={dialog} title="Xem trước câu {number}" wide>
  {#if shown}
    <h3>Màn hình chiếu, lúc công bố đáp án</h3>
    <div class="screen"><Question {game} {question} level="h4" /></div>
    <h3>Điện thoại</h3>
    <div class="phone">
      <Multiplier value={question.multiplier} />
      <p class="text">{question.text}</p>
      {#if question.image}
        <img src="/media/{question.image.id}.webp" alt={question.image.decorative ? '' : question.image.alt} />
      {/if}
      <!-- inert: chỉ để xem, không bấm hay focus được. -->
      <div class="answers" inert>
        {#each question.options as option, i (option.id)}
          <AnswerTile color={answerColor(question.kind, i)} label={option.text} />
        {/each}
      </div>
    </div>
  {/if}
  <div class="actions"><Button onclick={() => dialog.close()}>Đóng</Button></div>
</Dialog>

<style>
  h3 {
    font-size: var(--text-l);
  }
  .screen,
  .phone {
    padding: var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--paper);
  }
  .phone {
    display: grid;
    justify-items: start;
    gap: var(--space-4);
    inline-size: min(100%, 23rem);
  }
  .text {
    font: 800 var(--text-l) / 1.2 var(--font-display);
  }
  .answers {
    inline-size: 100%;
    display: grid;
    gap: var(--space-4);
  }
  img {
    inline-size: 100%;
    block-size: 10rem;
    object-fit: contain;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .actions {
    display: flex;
    justify-content: end;
  }
</style>
