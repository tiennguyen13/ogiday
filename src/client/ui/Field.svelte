<script lang="ts">
  import type { Snippet } from 'svelte';

  type Control = { id: string; describedBy: string | undefined; invalid: 'true' | undefined };
  type Props = { label: string; hint?: string | undefined; error: string; children: Snippet<[Control]> };
  let { label, hint, error, children }: Props = $props();

  const id = $props.id();
  const describedBy = $derived(
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
  );
</script>

<!-- Khung chung của ô nhập: nhãn, gợi ý, viền và lỗi. `children` là chính ô nhập. -->
<div class="field">
  <label for={id}>{label}</label>
  {#if hint}<p id="{id}-hint" class="hint">{hint}</p>{/if}
  <div class="control">
    {@render children({ id, describedBy, invalid: error ? 'true' : undefined })}
  </div>
  <p id="{id}-error" class="error" aria-live="polite">
    {#if error}<span aria-hidden="true">✕</span> {error}{/if}
  </p>
</div>

<style>
  .field {
    display: grid;
    /* Cho ô nhập co lại dưới độ rộng mặc định của nó. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);
  }
  label {
    font-weight: 600;
  }
  .hint {
    color: var(--ink-soft);
    font-size: var(--text-s);
  }
  .control {
    display: flex;
    margin-block-start: var(--space-1);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);

    &:has(> :global(input:focus-visible)) {
      outline: 0.2rem solid var(--ink);
      outline-offset: 0.2rem;
    }
    &:has(> :global([aria-invalid='true'])) {
      border-color: var(--wrong);
    }
    & > :global(input) {
      flex: 1;
      min-inline-size: 0;
      min-block-size: 3rem;
      padding-inline: var(--space-4);
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
    }
    & > :global(input:focus) {
      outline: none;
    }
  }
  .error {
    margin-block-start: var(--space-2);
    min-block-size: 1.5em;
    color: var(--wrong);
    font-size: var(--text-s);
    font-weight: 600;
  }
</style>
