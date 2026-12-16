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

  let { onlogout }: { onlogout: () => void } = $props();

  const room = new HostRoom(() => onlogout());
  onDestroy(() => room.close());
  const route = $derived(router.route);
</script>

{#if room.state}
  <Stage {room} state={room.state} />
{:else}
  <Shell {route} online={room.online} {onlogout}>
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
