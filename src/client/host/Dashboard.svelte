<script lang="ts">
  import { onDestroy } from 'svelte';
  import Home from './Home.svelte';
  import { HostRoom } from './room.svelte.ts';
  import Stage from './Stage.svelte';

  let { onlogout }: { onlogout: () => void } = $props();

  const room = new HostRoom(() => onlogout());
  onDestroy(() => room.close());
</script>

{#if room.state}
  <Stage {room} state={room.state} />
{:else}
  <Home {room} {onlogout} />
{/if}
