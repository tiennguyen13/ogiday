<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import type { AnswerColor } from './answers.ts';
  import Shape from './Shape.svelte';

  type Props = HTMLButtonAttributes & { color: AnswerColor; label: string };
  let { color, label, ...rest }: Props = $props();
</script>

<button type="button" class={color} {...rest}>
  <span class="shape"><Shape {color} /></span>
  <span>{label}</span>
</button>

<style>
  button {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    inline-size: 100%;
    min-block-size: var(--tile-min, 5rem);
    padding: var(--space-2) var(--space-4);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--tile);
    color: var(--ink);
    font: 700 var(--text-l) / 1.25 var(--font-display);
    text-align: start;
    box-shadow: var(--lift) var(--lift) 0 var(--ink);
    cursor: pointer;
    touch-action: manipulation;
    transition:
      translate var(--press),
      box-shadow var(--press);

    &:is(:active:not(:disabled), [aria-pressed='true']) {
      translate: var(--lift) var(--lift);
      box-shadow: 0 0 0 var(--ink);
    }
    &[aria-pressed='true'] {
      outline: 0.25rem solid var(--ink);
      outline-offset: 0.15rem;
    }
    &:disabled:not([aria-pressed='true']) {
      --tile: var(--surface);
      border-style: dashed;
      box-shadow: none;
      cursor: default;
    }
    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  }
  span {
    min-inline-size: 0;
  }
  .shape {
    flex: none;
    font-size: var(--shape-size, 2.5rem);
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
</style>
