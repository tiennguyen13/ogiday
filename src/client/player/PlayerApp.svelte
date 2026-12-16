<script lang="ts">
  import Poster from '../ui/Poster.svelte';
</script>

<main>
  <Poster />
  <div class="copy">
    <h1>Ô Gì Đây?</h1>
    <p class="lead">Chưa có phòng nào mở.</p>
    <p>Khi chủ phòng bắt đầu, bạn quét mã QR trên màn hình chung hoặc nhập mã PIN tại đây.</p>
  </div>
</main>

<style>
  main {
    display: grid;
    align-content: center;
    gap: var(--space-8);
    inline-size: min(100%, 34rem);
    margin-inline: auto;
    padding: max(var(--space-6), env(safe-area-inset-top)) var(--space-6)
      max(var(--space-6), env(safe-area-inset-bottom));
  }
  .copy {
    display: grid;
    gap: var(--space-2);
  }
  .lead {
    font-size: var(--text-l);
    font-weight: 600;
  }
</style>
