<script lang="ts">
  import type { Snippet } from 'svelte';
  let { children }: { children: Snippet } = $props();
</script>

<div>{@render children()}</div>

<style>
  div {
    display: grid;
    gap: var(--space-6);
    padding: clamp(var(--space-4), 5vw, var(--space-8));
    border: var(--line);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface);
    box-shadow: calc(var(--lift) * 1.6) calc(var(--lift) * 1.6) 0 var(--ink);
  }
</style>
