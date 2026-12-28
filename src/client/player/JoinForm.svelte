<script lang="ts">
  import { tick } from 'svelte';
  import { NAME_MAX, PIN_LENGTH, ROOM_NOT_FOUND } from '../../shared/game.ts';
  import Button from '../ui/Button.svelte';
  import Field from '../ui/Field.svelte';
  import Poster from '../ui/Poster.svelte';
  import type { PlayerSession } from './session.svelte.ts';

  let { session }: { session: PlayerSession } = $props();

  const qrPin = new URLSearchParams(location.search).get('pin')?.replace(/\D/g, '') ?? '';
  let pin = $state(qrPin);
  let editingPin = $state(qrPin.length !== PIN_LENGTH);
  let pinError = $state('');
  let nameError = $state('');
  let error = $state('');
  let busy = $state(false);
  let pinInput = $state<HTMLInputElement>();
  let nameInput: HTMLInputElement;

  const checkPin = () =>
    /^\d+$/.test(pin) && pin.length === PIN_LENGTH ? '' : `Mã PIN gồm ${PIN_LENGTH} chữ số.`;
  const checkName = () => (session.name.trim() ? '' : 'Hãy nhập tên của bạn.');

  async function editPin() {
    editingPin = true;
    error = '';
    await tick();
    pinInput?.focus();
    pinInput?.select();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    pin = pin.replace(/\s/g, '');
    pinError = checkPin();
    nameError = checkName();
    error = '';
    if (pinError) return pinInput?.focus();
    if (nameError) return nameInput.focus();
    busy = true;
    const result = await session.join(pin, session.name);
    busy = false;
    if (result === ROOM_NOT_FOUND) {
      // PIN điền sẵn từ QR hoặc lần trước có thể đã cũ: mở lại ô nhập và báo lỗi ngay tại đó.
      pinError = result;
      await editPin();
    } else {
      error = result;
    }
  }
</script>

<main>
  <Poster />
  <h1>Ô Gì Đây?</h1>
  <form onsubmit={submit} novalidate>
    {#if editingPin}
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
    {:else}
      <div class="room-pin">
        <p>Mã PIN <strong>{pin}</strong></p>
        <Button variant="plain" disabled={busy} onclick={editPin}>Đổi mã PIN</Button>
      </div>
    {/if}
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
    justify-self: center;
    inline-size: min(100%, 34rem);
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
  .room-pin {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-block-end: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: var(--border-soft);
    border-radius: var(--radius);
    background: var(--surface-raised);
    font-size: var(--text-s);

    & strong {
      font: 800 var(--text-l) / 1 var(--font-display);
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.05em;
    }
  }
  .notice {
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
</style>
