<script lang="ts">
  import { onMount } from 'svelte';
  import { PODIUM_STEPS_MS, type HostView } from '../../shared/game.ts';
  import { serverNow } from '../ui/clock.ts';
  import { formatNumber } from '../ui/format.ts';
  import { reducedMotion } from '../ui/motion.ts';
  import Confetti from './Confetti.svelte';
  import { sound } from './sound.svelte.ts';

  let { game }: { game: HostView } = $props();

  const CUES = ['first', 'second', 'third'] as const;
  const NAMES_SHOWN = 3;

  /** Mỗi bục là một hạng. Người đồng hạng đứng chung, nên một bục có thể trống. */
  const steps = $derived(
    ([1, 2, 3] as const).flatMap((place) => {
      const players = game.ranking.filter((p) => p.podiumPlace === place);
      return players.length ? [{ place, players, score: players[0]?.score ?? 0 }] : [];
    }),
  );
  const winners = $derived(steps.find((s) => s.place === 1)?.players ?? []);

  /**
   * Tính theo giờ server, nên tải lại trang giữa chừng chỉ chạy tiếp phần còn lại, và điện
   * thoại luôn công bố cùng lúc với màn hình này.
   */
  const waitFor = (place: 1 | 2 | 3) =>
    game.startedAt + (PODIUM_STEPS_MS[place - 1] ?? 0) - serverNow();
  /** Đã công bố từ trước khi mở trang: hiện ngay, không hoạt hình, không nhạc. */
  const early: number[] = ([1, 2, 3] as const).filter((place) => waitFor(place) <= 0);
  let shown = $state.raw(early);
  let celebrate = $state(false);

  // onMount thay vì $effect: $effect sẽ chạy lại, và phát lại nhạc, khi có người mất kết nối.
  onMount(() => {
    const timers = steps
      .filter(({ place }) => !shown.includes(place))
      .map(({ place }) =>
        setTimeout(() => {
          shown = [...shown, place];
          const cue = CUES[place - 1];
          if (cue) sound.play(cue);
          if (place === 1) celebrate = !reducedMotion();
        }, waitFor(place)),
      );
    return () => timers.forEach(clearTimeout);
  });
</script>

<p class="sr-only" role="status">
  {#if winners.length && shown.includes(1)}Hạng nhất: {winners.map((p) => p.name).join(', ')}{/if}
</p>

<div class="podium">
  <h1>Lên bục nào!</h1>
  {#if steps.length}
    <!-- Trong DOM là hạng 1, 2, 3. Trên màn hình hạng 1 đứng giữa như bục thật. -->
    <ol>
      {#each steps as { place, players, score } (place)}
        <li
          class={[
            `place-${place}`,
            shown.includes(place) ? !early.includes(place) && 'rising' : 'waiting',
          ]}
        >
          <div class="column">
            <div class={['names', players.length > 1 && 'shared']}>
              {#each players.slice(0, NAMES_SHOWN) as player (player.id)}
                <span>{player.name}</span>
              {/each}
              {#if players.length > NAMES_SHOWN}
                <span class="more">và {players.length - NAMES_SHOWN} người nữa</span>
              {/if}
            </div>
            <span>{formatNumber(score)} điểm</span>
            <div class="block"><span class="sr-only">Hạng </span>{place}</div>
          </div>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="nobody">Trận này chưa ai ghi được điểm. Làm ván nữa nhé!</p>
  {/if}
</div>
{#if celebrate}<Confetti />{/if}

<style>
  .podium {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: var(--space-6);
    inline-size: min(100%, 72rem);
    margin-inline: auto;
    text-align: center;
  }
  ol {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: end;
    gap: clamp(var(--space-2), 2vw, var(--space-6));
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    grid-row: 1;
    /* Che phần bục còn nằm dưới sàn. Chừa chỗ cho viền và bóng. */
    overflow: clip;
    overflow-clip-margin: 0.5rem;

    /* Giữ chỗ nhưng ẩn cả với trình đọc màn hình cho tới lúc công bố. */
    &.waiting {
      visibility: hidden;
    }
  }
  .column {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    font-size: var(--text-l);
    font-weight: 600;
  }
  /* Chỉ bục vừa được công bố mới trồi lên; bục có sẵn khi tải lại trang thì đứng yên. */
  .rising .column {
    @media (prefers-reduced-motion: no-preference) {
      animation: rise 600ms cubic-bezier(0.2, 1.3, 0.4, 1);
    }
  }
  .names {
    display: grid;
    max-inline-size: 100%;
    font: 800 var(--text-xl) / 1.2 var(--font-display);
    overflow-wrap: anywhere;

    &.shared {
      font-size: var(--text-l);
    }
  }
  .more {
    font: 600 var(--text-m) / 1.4 var(--font-body);
  }
  .nobody {
    align-self: center;
    justify-self: center;
    font-size: var(--text-l);
  }
  .block {
    inline-size: 100%;
    block-size: var(--height);
    padding-block-start: var(--space-3);
    border: var(--line);
    border-block-end: 0;
    border-radius: var(--radius) var(--radius) 0 0;
    background: var(--tile);
    font: 800 clamp(3rem, 2rem + 4vw, 7rem) / 1 var(--font-display);
  }
  .place-1 {
    --height: clamp(8rem, 42dvh, 28rem);
    --tile: var(--sun);
    grid-column: 2;
  }
  .place-2 {
    --height: clamp(6rem, 30dvh, 20rem);
    --tile: var(--sky);
    grid-column: 1;
  }
  .place-3 {
    --height: clamp(5rem, 20dvh, 13rem);
    --tile: var(--coral);
    grid-column: 3;
  }
  @keyframes rise {
    from {
      translate: 0 calc(100% + 1rem);
    }
  }
</style>
