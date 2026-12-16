<script lang="ts">
  import Button from '../ui/Button.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import Poster from '../ui/Poster.svelte';
  import { api } from './api.ts';

  let { onlogout }: { onlogout: () => void } = $props();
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
  <p class="error" role="alert">{error}</p>
  <main>
    <div class="art"><Poster /></div>
    <h1 {@attach focusOnMount}>Chưa có bộ câu hỏi nào</h1>
    <p>Bộ câu hỏi bạn tạo sẽ nằm ở đây, sẵn sàng để mở trận.</p>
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
  .error:empty {
    display: none;
  }
  .error {
    color: var(--wrong);
    font-weight: 600;
  }
  main {
    flex: 1;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: var(--space-4);
    text-align: center;
  }
  .art {
    inline-size: min(100%, 24rem);
    margin-block-end: var(--space-4);
  }
  h1 {
    font-size: var(--text-xl);
  }
</style>
