<script lang="ts">
  import { cubicOut } from 'svelte/easing';
  import { Tween } from 'svelte/motion';
  import { formatNumber } from './format.ts';
  import { reducedMotion } from './motion.ts';

  let { from, to }: { from: number; to: number } = $props();

  // svelte-ignore state_referenced_locally
  const value = new Tween(from, { duration: reducedMotion() ? 0 : 800, easing: cubicOut });
  $effect(() => void value.set(to));
</script>

<!-- Trình đọc màn hình chỉ thấy số cuối, không đọc các số đang chạy. -->
<span aria-hidden="true">{formatNumber(Math.round(value.current))}</span><span class="sr-only"
  >{formatNumber(to)}</span
>
