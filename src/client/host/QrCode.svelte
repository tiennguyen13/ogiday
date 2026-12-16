<script lang="ts">
  import { encode } from 'uqr';

  let { value, label }: { value: string; label: string } = $props();

  const qr = $derived(encode(value, { ecc: 'M', border: 3 }));
  const path = $derived(
    qr.data
      .flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')))
      .join(''),
  );
</script>

<svg viewBox="0 0 {qr.size} {qr.size}" role="img" aria-label={label} shape-rendering="crispEdges">
  <rect width="100%" height="100%" fill="white" />
  <path d={path} fill="black" />
</svg>

<style>
  svg {
    display: block;
    inline-size: 100%;
    border: var(--line);
    border-radius: var(--radius);
    forced-color-adjust: none;
  }
</style>
