<script lang="ts">
  import type { HostSession } from '../../shared/auth.ts';
  import Button from '../ui/Button.svelte';
  import { api } from './api.ts';
  import PasswordForm from './PasswordForm.svelte';
  import Dashboard from './Dashboard.svelte';

  let session = $state<HostSession>();
  let error = $state('');

  async function load() {
    error = '';
    const result = await api.session();
    if (result.ok) session = result.data;
    else error = result.error;
  }
  load();
</script>

{#if error}
  <main>
    <h1>Chưa mở được trang</h1>
    <p role="alert">{error}</p>
    <Button onclick={load}>Thử lại</Button>
  </main>
{:else if !session}
  <main aria-busy="true"><p role="status">Đang tải…</p></main>
{:else if session.authenticated}
  <Dashboard onlogout={() => (session = { configured: true, authenticated: false })} />
{:else}
  <PasswordForm
    mode={session.configured ? 'login' : 'setup'}
    onsuccess={(next) => (session = next)}
  />
{/if}

<style>
  main {
    display: grid;
    place-content: center;
    justify-items: start;
    gap: var(--space-4);
    padding: var(--space-6);
  }
  h1 {
    font-size: var(--text-xl);
  }
</style>
