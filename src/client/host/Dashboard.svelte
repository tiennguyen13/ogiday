<script lang="ts">
  import { onDestroy } from 'svelte';
  import Editor from './Editor.svelte';
  import GameResult from './GameResult.svelte';
  import History from './History.svelte';
  import Library from './Library.svelte';
  import { HostRoom } from './room.svelte.ts';
  import { router } from './route.svelte.ts';
  import Shell from './Shell.svelte';
  import Stage from './Stage.svelte';
  import Button from '../ui/Button.svelte';

  let { onlogout }: { onlogout: () => void } = $props();

  const room = new HostRoom(() => onlogout());
  onDestroy(() => room.close());
  const route = $derived(router.route);
</script>

{#if room.state}
  {#key room.state.roomId}
    <Stage {room} state={room.state} />
  {/key}
{:else}
  <Shell {route} online={room.online} {onlogout}>
    {#if room.notice}
      <div class="notice" role="alert">
        <p>{room.notice}</p>
        <Button variant="plain" onclick={() => (room.notice = '')}>Đã hiểu</Button>
      </div>
    {/if}
    {#if route.page === 'quiz'}
      {#key route.id}<Editor id={route.id} {room} />{/key}
    {:else if route.page === 'history'}
      <History />
    {:else if route.page === 'game'}
      {#key route.id}<GameResult id={route.id} />{/key}
    {:else}
      <Library {room} />
    {/if}
  </Shell>
{/if}

<style>
  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-block-end: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 2px solid var(--wrong);
    border-radius: var(--radius);
  }
</style>
