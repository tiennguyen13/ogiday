<script lang="ts">
  import { onMount } from 'svelte';
  import { PODIUM_STEPS_MS, type PlayerView } from '../../shared/game.ts';
  import { serverNow } from '../ui/clock.ts';
  import { focusOnMount } from '../ui/focus.ts';
  import { formatNumber } from '../ui/format.ts';

  let { view }: { view: PlayerView } = $props();

  /** Chờ màn hình chung công bố xong hạng nhất, để điện thoại không làm lộ kết quả. */
  const remaining = () => view.startedAt + PODIUM_STEPS_MS[0] + 600 - serverNow();
  let ready = $state(remaining() <= 0);
  onMount(() => {
    if (ready) return;
    const timer = setTimeout(() => (ready = true), remaining());
    return () => clearTimeout(timer);
  });
</script>

{#if ready}
  <div class="pop">
    <p class="eyebrow">Chung cuộc</p>
    <h1 {@attach focusOnMount}>Hạng {view.rank}/{view.playerCount}</h1>
    <p class="big">{formatNumber(view.score)} điểm</p>
    {#if view.podiumPlace}<p>Bạn đã lên bục!</p>{/if}
  </div>
{:else}
  <h1 {@attach focusOnMount}>Ai lên bục đây?</h1>
  <p>Nhìn lên màn hình chung nhé.</p>
{/if}

<style>
  .pop {
    display: grid;
    gap: var(--space-4);
  }
  .eyebrow {
    color: var(--ink-soft);
    font-weight: 600;
  }
  .big {
    font: 800 var(--text-xl) / 1.2 var(--font-display);
  }
</style>
