<script lang="ts">
  import { serverNow } from './clock.ts';

  let { endsAt, seconds }: { endsAt: number; seconds: number } = $props();

  const remaining = () => Math.max(0, endsAt - serverNow());
  let left = $state(0);

  $effect(() => {
    left = remaining();
    const timer = setInterval(() => (left = remaining()), 200);
    return () => clearInterval(timer);
  });
</script>

<!-- Thanh chạy bằng animation của compositor; con số chỉ cập nhật để đọc. -->
<div class="countdown" role="timer" aria-label="Thời gian còn lại">
  <span class="number">{Math.ceil(left / 1000)}<span class="sr-only">&nbsp;giây</span></span>
  <div class="track" aria-hidden="true">
    {#key endsAt}
      <div
        class="bar"
        style:animation-duration="{seconds}s"
        style:animation-delay="{remaining() - seconds * 1000}ms"
      ></div>
    {/key}
  </div>
</div>

<style>
  .countdown {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .number {
    min-inline-size: 1.6em;
    font: 800 var(--text-xl) / 1 var(--font-display);
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .track {
    flex: 1;
    block-size: 1.25rem;
    border: var(--line);
    border-radius: 99rem;
    background: var(--surface);
    overflow: clip;

    @media (prefers-reduced-motion: reduce) {
      display: none;
    }
  }
  .bar {
    block-size: 100%;
    background: var(--ink);
    transform-origin: left;
    animation: shrink linear both;
  }
  @keyframes shrink {
    to {
      transform: scaleX(0);
    }
  }
</style>
