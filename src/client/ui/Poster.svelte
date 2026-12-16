<script lang="ts">
  import { ANSWER_COLORS } from './answers.ts';
  import Shape from './Shape.svelte';
</script>

<!-- Tranh trang trí: bốn ô màu in lệch bản như in lụa. -->
<div class="poster" aria-hidden="true">
  {#each ANSWER_COLORS as color (color)}
    <div class="{color} cell"><Shape {color} /></div>
  {/each}
</div>

<style>
  .poster {
    display: grid;
    grid-template-columns: repeat(var(--poster-columns, 4), 1fr);
    border: var(--line);
    border-radius: calc(var(--radius) * 1.5);
    overflow: clip;
    background: var(--ink);
    gap: 0.15rem;
  }
  .cell {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    container-type: inline-size;
    background:
      radial-gradient(circle, color-mix(in oklab, var(--tile), var(--ink) 16%) 22%, transparent 24%) 0 0 /
        0.6rem 0.6rem,
      var(--tile);

    & :global(svg) {
      font-size: 58cqi;
      filter: drop-shadow(0.07em 0.05em 0 var(--paper));
    }
  }
  .coral {
    --tile: var(--coral);
  }
  .sun {
    --tile: var(--sun);
  }
  .mint {
    --tile: var(--mint);
  }
  .sky {
    --tile: var(--sky);
  }
</style>
