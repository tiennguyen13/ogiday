<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';

  type Props = HTMLButtonAttributes & { variant?: 'primary' | 'plain' };
  let { variant = 'primary', type = 'button', class: className, children, ...rest }: Props = $props();
</script>

<button {type} class={[variant, className]} {...rest}>{@render children?.()}</button>

<style>
  button {
    min-block-size: 3rem;
    padding: var(--space-3) var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--action);
    color: var(--ink);
    font: 600 var(--text-m) / 1.25 var(--font-body);
    box-shadow: var(--lift) var(--lift) 0 var(--ink);
    cursor: pointer;
    touch-action: manipulation;
    transition:
      translate var(--press),
      box-shadow var(--press);

    &:active:not(:disabled) {
      translate: var(--lift) var(--lift);
      box-shadow: 0 0 0 var(--ink);
    }

    &:disabled {
      cursor: progress;
      background: var(--paper);
      box-shadow: none;
    }

    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  }

  .plain {
    background: var(--surface);
    box-shadow: none;

    &:hover {
      background: var(--paper);
    }
    &:active:not(:disabled) {
      translate: none;
      background: var(--action);
    }
  }
</style>
