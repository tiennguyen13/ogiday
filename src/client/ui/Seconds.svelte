<script lang="ts">
  import { serverNow } from './clock.ts';

  let { endsAt }: { endsAt: number } = $props();

  let left = $state(0);

  $effect(() => {
    const update = () => (left = Math.ceil(Math.max(0, endsAt - serverNow()) / 1000));
    update();
    const timer = setInterval(update, 200);
    return () => clearInterval(timer);
  });
</script>

{left}
