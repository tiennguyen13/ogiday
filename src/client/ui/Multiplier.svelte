<script lang="ts">
  import type { Multiplier } from '../../shared/game.ts';
  let { value, small = false }: { value: Multiplier; small?: boolean } = $props();
</script>

{#if value > 1}<span class={{ small }}>×{value} điểm</span>{/if}

<style>
  span {
    display: inline-block;
    padding: 0.15em 0.7em;
    border-radius: 99rem;
    background: var(--ink);
    color: var(--paper);
    font: 800 var(--text-l) / 1.4 var(--font-display);
    white-space: nowrap;

    &.small {
      font-size: var(--text-s);
    }

    @media (forced-colors: active) {
      border: 0.1rem solid CanvasText;
      color: CanvasText;
    }
  }
</style>
