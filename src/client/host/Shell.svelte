<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from '../ui/Button.svelte';
  import { api } from './api.ts';
  import type { Route } from './route.svelte.ts';

  type Props = { route: Route; online: boolean; onlogout: () => void; children: Snippet };
  let { route, online, onlogout, children }: Props = $props();

  let error = $state('');
  const TITLES: Record<Route['page'], string> = {
    library: 'Bộ câu hỏi',
    quiz: 'Soạn câu hỏi',
    history: 'Lịch sử',
    game: 'Kết quả trận',
  };
  const inHistory = $derived(route.page === 'history' || route.page === 'game');

  async function logout() {
    const result = await api.logout();
    if (result.ok) onlogout();
    else error = result.error;
  }
</script>

<svelte:head><title>{TITLES[route.page]} | Ô Gì Đây?</title></svelte:head>

<div class="page">
  <header>
    <span class="brand">Ô Gì Đây?</span>
    <nav aria-label="Chính">
      <a href="#/" aria-current={inHistory ? undefined : route.page === 'library' ? 'page' : 'true'}>Bộ câu hỏi</a>
      <a href="#/lich-su" aria-current={inHistory ? (route.page === 'history' ? 'page' : 'true') : undefined}>Lịch sử</a>
    </nav>
    <Button variant="plain" onclick={logout}>Đăng xuất</Button>
  </header>
  <p class="error" role="alert">
    {#if error}{error}{:else if !online}Mất kết nối với server. Đang nối lại…{/if}
  </p>
  <main>{@render children()}</main>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    padding: var(--space-4) clamp(var(--space-4), 3vw, var(--space-8));
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-8);
    /* Cùng bề rộng với nội dung để logo và tiêu đề thẳng hàng. */
    inline-size: min(100%, 76rem);
    margin-inline: auto;

    @media (width < 34rem) {
      gap: var(--space-2);
    }
  }
  .brand {
    font: 800 var(--text-l) / 1 var(--font-display);

    @media (width < 34rem) {
      display: none;
    }
  }
  nav {
    display: flex;
    flex: 1;
    gap: var(--space-2);
  }
  a {
    display: inline-flex;
    align-items: center;
    min-block-size: 3rem;
    padding-inline: clamp(var(--space-2), 2vw, var(--space-4));
    border-block-end: 0.2rem solid transparent;
    color: inherit;
    font-weight: 600;
    text-decoration: none;

    &:hover {
      border-color: var(--ink-soft);
    }
    &[aria-current] {
      border-color: var(--ink);
    }
  }
  .error {
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
  main {
    inline-size: min(100%, 76rem);
    margin-inline: auto;
    padding-block: var(--space-8);
  }
</style>
