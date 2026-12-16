<script lang="ts">
  import Button from '../ui/Button.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import Game from './Game.svelte';
  import JoinForm from './JoinForm.svelte';
  import { PlayerSession } from './session.svelte.ts';

  const session = new PlayerSession();
</script>

<div class="shell">
  <p class="offline" role="status">
    {#if !session.online && !session.replaced}Mất kết nối. Đang nối lại…{/if}
  </p>
  {#if session.replaced}
    <main class="message">
      <h1 {@attach focusOnMount}>Bạn đang chơi ở nơi khác</h1>
      <p>Phòng này vừa được mở ở một tab hoặc máy khác.</p>
      <Button onclick={() => session.takeOver()}>Chơi ở đây</Button>
    </main>
  {:else if session.view}
    <Game {session} view={session.view} />
  {:else if session.resuming}
    <main class="message"><p role="status">Đang vào lại phòng…</p></main>
  {:else}
    <JoinForm {session} />
  {/if}
</div>

<style>
  .shell {
    display: grid;
    grid-template-rows: auto 1fr;
    inline-size: min(100%, 34rem);
    margin-inline: auto;
    padding: max(var(--space-4), env(safe-area-inset-top))
      max(var(--space-4), env(safe-area-inset-right))
      max(var(--space-6), env(safe-area-inset-bottom))
      max(var(--space-4), env(safe-area-inset-left));
  }
  .offline {
    font-weight: 600;

    &:not(:empty) {
      padding: var(--space-2) var(--space-4);
      border: var(--line);
      border-radius: var(--radius);
      background: var(--sun);
    }
  }
  .message {
    display: grid;
    place-content: center;
    justify-items: start;
    gap: var(--space-4);
  }
  h1 {
    font-size: var(--text-xl);
  }
</style>
