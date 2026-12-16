<script lang="ts">
  import type { AnswerColor } from './answers.ts';
  let { color }: { color: AnswerColor } = $props();
</script>

<svg viewBox="0 0 48 48" aria-hidden="true">
  {#if color === 'coral'}
    <path d="M25 3c2 9 14 14 14 27a15 15 0 0 1-30 0c0-7 4-10 6-16 3 2 5 5 5 8 4-4 6-11 5-19Z" />
    <path class="cut" d="M24 27c1 4 6 6 6 11a6 6 0 0 1-12 0c0-5 5-6 6-11Z" />
  {:else if color === 'sun'}
    <path d="M24.0 2.0L28.0 9.0L35.0 4.9L35.0 13.0L43.1 13.0L39.0 20.0L46.0 24.0L39.0 28.0L43.1 35.0L35.0 35.0L35.0 43.1L28.0 39.0L24.0 46.0L20.0 39.0L13.0 43.1L13.0 35.0L4.9 35.0L9.0 28.0L2.0 24.0L9.0 20.0L4.9 13.0L13.0 13.0L13.0 4.9L20.0 9.0Z" />
    <circle class="cut" cx="24" cy="24" r="7.5" />
  {:else if color === 'mint'}
    <path d="M43 5c2 22-6 37-22 37-5 0-9-2-11-4l-4 6-4-3 6-8C2 17 18 5 43 5Z" />
    <path class="vein" d="M13 34c6-9 13-14 21-19" />
  {:else}
    <path d="M24 2c9 12 16 19 16 28a16 16 0 0 1-32 0c0-9 7-16 16-28Z" />
    <path class="vein" d="M16 31a8 8 0 0 0 7 8" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    inline-size: 1em;
    block-size: 1em;
    fill: currentColor;
    flex: none;
  }
  .cut {
    fill: var(--tile, var(--paper));
  }
  .vein {
    fill: none;
    stroke: var(--tile, var(--paper));
    stroke-width: 3.5;
    stroke-linecap: round;
  }
</style>
