<script lang="ts">
  import { NAME_MAX, PIN_LENGTH } from '../../shared/game.ts';
  import Button from '../ui/Button.svelte';
  import Field from '../ui/Field.svelte';
  import Poster from '../ui/Poster.svelte';
  import type { PlayerSession } from './session.svelte.ts';

  let { session }: { session: PlayerSession } = $props();

  let pin = $state(new URLSearchParams(location.search).get('pin')?.replace(/\D/g, '') ?? '');
  let pinError = $state('');
  let nameError = $state('');
  let error = $state('');
  let busy = $state(false);
  let pinInput: HTMLInputElement;
  let nameInput: HTMLInputElement;

  const checkPin = () =>
    /^\d+$/.test(pin) && pin.length === PIN_LENGTH ? '' : `Mã PIN gồm ${PIN_LENGTH} chữ số.`;
  const checkName = () => (session.name.trim() ? '' : 'Hãy nhập tên của bạn.');

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    pin = pin.replace(/\s/g, '');
    pinError = checkPin();
    nameError = checkName();
    error = '';
    if (pinError) return pinInput.focus();
    if (nameError) return nameInput.focus();
    busy = true;
    error = await session.join(pin, session.name);
    busy = false;
  }
</script>

<main>
  <Poster />
  <h1>Ô Gì Đây?</h1>
  <form onsubmit={submit} novalidate>
    <Field label="Mã PIN" hint="{PIN_LENGTH} chữ số trên màn hình chung." error={pinError}>
      {#snippet children({ id, describedBy, invalid })}
        <input
          {id}
          class="pin"
          bind:this={pinInput}
          bind:value={pin}
          name="pin"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          enterkeyhint="next"
          required
          aria-invalid={invalid}
          aria-describedby={describedBy}
          oninput={() => (pinError = '')}
          onblur={() => pin && (pinError = checkPin())}
        />
      {/snippet}
    </Field>
    <Field label="Tên của bạn" error={nameError}>
      {#snippet children({ id, describedBy, invalid })}
        <input
          {id}
          bind:this={nameInput}
          bind:value={session.name}
          name="nickname"
          type="text"
          autocomplete="nickname"
          spellcheck="false"
          maxlength={NAME_MAX}
          enterkeyhint="go"
          required
          aria-invalid={invalid}
          aria-describedby={describedBy}
          oninput={() => (nameError = '')}
        />
      {/snippet}
    </Field>
    <p class="notice" role="alert">{error || session.notice}</p>
    <Button type="submit" disabled={busy}>{busy ? 'Đang vào…' : 'Vào chơi'}</Button>
  </form>
</main>

<style>
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    gap: var(--space-6);
  }
  h1 {
    font-size: var(--text-xl);
  }
  form {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
  }
  form input.pin {
    font: 800 var(--text-xl) / 1.2 var(--font-display);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.12em;
  }
  .notice {
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
</style>
