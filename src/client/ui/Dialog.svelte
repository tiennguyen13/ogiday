<script lang="ts">
  import type { Snippet } from 'svelte';
  import { lightDismiss } from './light-dismiss.ts';

  let { title, children }: { title: string; children: Snippet } = $props();

  const id = $props.id();
  let dialog: HTMLDialogElement;

  export const open = () => dialog.showModal();
  export const close = () => dialog.close();
</script>

<dialog bind:this={dialog} closedby="any" aria-labelledby={id} {@attach lightDismiss}>
  <h2 {id}>{title}</h2>
  {@render children()}
</dialog>

<style>
  dialog {
    inline-size: min(36rem, calc(100% - var(--space-8)));
    max-block-size: calc(100dvh - var(--space-8));
    --dialog-padding: clamp(var(--space-4), 4vw, var(--space-8));
    padding: var(--dialog-padding);
    border: var(--line);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface);
    color: inherit;
    overscroll-behavior: contain;

    &::backdrop {
      background: color-mix(in oklab, var(--ink), transparent 40%);
    }
    &[open] {
      display: grid;
      gap: var(--space-6);
    }
  }
</style>
