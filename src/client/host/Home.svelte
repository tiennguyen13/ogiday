<script lang="ts">
  import Button from '../ui/Button.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import Panel from '../ui/Panel.svelte';
  import Poster from '../ui/Poster.svelte';
  import { api } from './api.ts';
  import type { HostRoom } from './room.svelte.ts';

  let { room, onlogout }: { room: HostRoom; onlogout: () => void } = $props();
  let error = $state('');

  async function logout() {
    const result = await api.logout();
    if (result.ok) onlogout();
    else error = result.error;
  }
</script>

<div class="page">
  <header>
    <span class="brand">Ô Gì Đây?</span>
    <Button variant="plain" onclick={logout}>Đăng xuất</Button>
  </header>
  <main>
    <h1 {@attach focusOnMount}>Mở phòng chơi</h1>
    <Panel>
      <Poster />
      <div class="quiz">
        <div>
          <h2>Khởi động</h2>
          <p>Bộ câu hỏi mẫu, 5 câu. Hợp để thử mạng và điện thoại.</p>
        </div>
        <Button disabled={!room.online} onclick={() => room.send({ type: 'create' })}>Mở phòng</Button>
      </div>
      <p class="error" role="alert">{error || room.error}</p>
    </Panel>
  </main>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    padding: var(--space-4) var(--space-6);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .brand {
    font: 800 var(--text-l) / 1 var(--font-display);
  }
  main {
    flex: 1;
    display: grid;
    align-content: center;
    gap: var(--space-6);
    inline-size: min(100%, 40rem);
    margin-inline: auto;
    padding-block: var(--space-6);
  }
  .quiz {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .error {
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
</style>
