<script lang="ts">
  import type { HostState } from '../../shared/game.ts';
  import QrCode from './QrCode.svelte';
  import type { HostRoom } from './room.svelte.ts';

  let { room, state: view }: { room: HostRoom; state: HostState } = $props();

  const id = $props.id();
  let picked = $state('');
  /** Máy có thể đổi mạng giữa chừng, nên chỉ giữ lựa chọn khi địa chỉ đó còn tồn tại. */
  const url = $derived(view.joinUrls.includes(picked) ? picked : view.joinUrls[0]);
  const players = $derived(view.game.players);
</script>

<div class="lobby">
  <section class="join">
    {#if url}
      <div class="qr"><QrCode value="{url}/?pin={view.pin}" label="Mã QR để vào phòng" /></div>
      <div class="how">
        <p>Cùng Wi-Fi, quét mã hoặc mở</p>
        <p class="url">{url.replace('http://', '')}</p>
        <h1><span class="pin-label">Mã PIN</span> <span class="pin">{view.pin}</span></h1>
        {#if view.joinUrls.length > 1}
          <label for={id}>Máy này có nhiều mạng. Điện thoại không vào được thì đổi địa chỉ:</label>
          <select {id} value={url} onchange={(e) => (picked = e.currentTarget.value)}>
            {#each view.joinUrls as option (option)}
              <option value={option}>{option.replace('http://', '')}</option>
            {/each}
          </select>
        {/if}
      </div>
    {:else}
      <div class="how">
        <h1>Máy chưa nối mạng</h1>
        <p>Hãy kết nối Wi-Fi để điện thoại vào được phòng.</p>
      </div>
    {/if}
  </section>

  <section>
    <h2>{players.length ? `${players.length} người đã vào` : 'Đang chờ người chơi…'}</h2>
    <ul>
      {#each players as player (player.id)}
        <li class:away={!player.connected}>
          <span>{player.name}{#if !player.connected}&nbsp;(mất mạng){/if}</span>
          <button
            type="button"
            aria-label="Mời {player.name} ra"
            onclick={() => room.send({ type: 'kick', roomId: view.roomId, playerId: player.id })}>✕</button
          >
        </li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .lobby {
    display: grid;
    align-content: center;
    gap: var(--space-12);
  }
  .join {
    display: grid;
    align-items: center;
    gap: var(--space-8);

    @media (width >= 48rem) {
      grid-template-columns: auto 1fr;
    }
  }
  .qr {
    inline-size: min(100%, max(16rem, 44dvh));
  }
  .how {
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-l);
  }
  .url {
    font: 800 var(--text-xl) / 1.2 var(--font-display);
    overflow-wrap: anywhere;
  }
  .pin-label {
    display: block;
    font-size: var(--text-l);
  }
  .pin {
    font-size: clamp(3.5rem, 2rem + 7vw, 8rem);
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }
  label {
    margin-block-start: var(--space-4);
    font-size: var(--text-m);
  }
  select {
    justify-self: start;
    min-block-size: 3rem;
    padding-inline: var(--space-4);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    color: inherit;
    font: inherit;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin: var(--space-4) 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    padding-inline-start: var(--space-4);
    border: var(--line);
    border-radius: 99rem;
    background: var(--sun);
    font-size: var(--text-l);
    font-weight: 600;

    &.away {
      background: var(--surface);
      border-style: dashed;
    }
  }
  li button {
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
    border: 0;
    border-radius: 99rem;
    background: none;
    color: inherit;
    font: inherit;
    font-size: var(--text-m);
    cursor: pointer;

    &:hover {
      background: var(--surface);
    }
    &:focus-visible {
      outline-offset: -0.3rem;
    }
  }
</style>
