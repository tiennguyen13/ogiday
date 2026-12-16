<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  type Props = {
    label: string;
    hint?: string;
    /** Lỗi từ server hoặc từ lúc gửi form. */
    error: string;
    value: string;
    autocomplete: HTMLInputAttributes['autocomplete'];
    minlength?: number;
    maxlength: number;
  };
  let {
    label,
    hint,
    error = $bindable(),
    value = $bindable(),
    autocomplete,
    minlength,
    maxlength,
  }: Props = $props();

  const id = $props.id();
  let visible = $state(false);
  let input: HTMLInputElement;

  const describedBy = $derived(
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
  );

  function validate(): string {
    if (input.validity.valueMissing) return 'Hãy nhập mật khẩu.';
    if (minlength && input.value.length < minlength) {
      return `Mật khẩu cần ít nhất ${minlength} ký tự. Hiện có ${input.value.length}.`;
    }
    return '';
  }

  /** Trả về true nếu hợp lệ; nếu không thì hiện lỗi và đưa focus về ô này. */
  export function check(): boolean {
    error = validate();
    if (error) input.focus();
    return !error;
  }

  export function focus(): void {
    input.focus();
  }
</script>

<div class="field">
  <label for={id}>{label}</label>
  {#if hint}<p id="{id}-hint" class="hint">{hint}</p>{/if}
  <div class="control">
    <input
      {id}
      bind:this={input}
      bind:value
      name="password"
      type={visible ? 'text' : 'password'}
      required
      {autocomplete}
      {maxlength}
      autocapitalize="none"
      spellcheck="false"
      enterkeyhint="done"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      oninput={() => (error = '')}
      onblur={() => value && (error ||= validate())}
    />
    <button type="button" aria-controls={id} onclick={() => (visible = !visible)}>
      {visible ? 'Ẩn' : 'Hiện'}<span class="sr-only">&nbsp;mật khẩu</span>
    </button>
  </div>
  <p id="{id}-error" class="error" aria-live="polite">
    {#if error}<span aria-hidden="true">✕</span> {error}{/if}
  </p>
</div>

<style>
  .field {
    display: grid;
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

    &:focus-within {
      outline: 0.2rem solid var(--ink);
      outline-offset: 0.2rem;
    }
    &:has([aria-invalid='true']) {
      border-color: var(--wrong);
    }
  }
  input {
    flex: 1;
    min-inline-size: 0;
    min-block-size: 3rem;
    padding-inline: var(--space-4);
    border: 0;
    background: none;
    color: inherit;
    font: inherit;

    &:focus {
      outline: none;
    }
  }
  button {
    min-inline-size: 4rem;
    margin: var(--space-1);
    border: 0;
    border-radius: calc(var(--radius) - 0.25rem);
    background: var(--paper);
    color: inherit;
    font: 600 var(--text-s) / 1 var(--font-body);
    cursor: pointer;

    &:focus-visible {
      outline-offset: -0.2rem;
    }
  }
  .error {
    min-block-size: 1.5em;
    color: var(--wrong);
    font-size: var(--text-s);
    font-weight: 600;
  }
  .sr-only {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
