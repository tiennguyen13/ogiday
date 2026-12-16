<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import Field from './Field.svelte';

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

  let visible = $state(false);
  let input: HTMLInputElement;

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

<Field {label} {hint} {error}>
  {#snippet children({ id, describedBy, invalid })}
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
      aria-invalid={invalid}
      aria-describedby={describedBy}
      oninput={() => (error = '')}
      onblur={() => value && (error ||= validate())}
    />
    <button type="button" aria-controls={id} onclick={() => (visible = !visible)}>
      {visible ? 'Ẩn' : 'Hiện'}<span class="sr-only">&nbsp;mật khẩu</span>
    </button>
  {/snippet}
</Field>

<style>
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
</style>
