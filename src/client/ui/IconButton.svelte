<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';

  type Props = HTMLButtonAttributes & { label: string };
  let { label, children, ...rest }: Props = $props();
</script>

<button type="button" aria-label={label} title={label} {...rest}>
  <svg viewBox="0 0 24 24" aria-hidden="true">{@render children?.()}</svg>
</button>

<style>
  button {
    display: grid;
    place-items: center;
    inline-size: 3rem;
    block-size: 3rem;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    color: inherit;
    cursor: pointer;

    &:hover {
      background: var(--paper);
    }
  }
  svg {
    inline-size: 1.5rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
