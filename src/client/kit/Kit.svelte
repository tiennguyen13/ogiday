<script lang="ts">
  import AnswerTile from '../ui/AnswerTile.svelte';
  import { ANSWER_COLORS } from '../ui/answers.ts';
  import Button from '../ui/Button.svelte';
  import Panel from '../ui/Panel.svelte';
  import PasswordField from '../ui/PasswordField.svelte';
  import Poster from '../ui/Poster.svelte';

  const sample = ['Sông Hồng', 'Sông Mê Kông', 'Sông Đồng Nai', 'Sông Hương'];
  let picked = $state<number>();
  let password = $state('');
  let error = $state('Mật khẩu không đúng. Hãy thử lại.');
</script>

<main>
  <h1>Bộ giao diện</h1>
  <section>
    <h2>Con sông nào dài nhất Việt Nam tính cả phần ngoài lãnh thổ?</h2>
    <div class="answers">
      {#each ANSWER_COLORS as color, i (color)}
        <AnswerTile
          {color}
          label={sample[i] ?? ''}
          aria-pressed={picked === i}
          disabled={picked !== undefined && picked !== i}
          onclick={() => (picked = picked === i ? undefined : i)}
        />
      {/each}
    </div>
  </section>
  <section>
    <h2>Điều khiển</h2>
    <div class="row">
      <Button>Bắt đầu</Button>
      <Button variant="plain">Bỏ qua câu này</Button>
      <Button disabled>Đang lưu…</Button>
    </div>
    <Panel>
      <PasswordField label="Mật khẩu" bind:value={password} bind:error maxlength={128} autocomplete="off" />
    </Panel>
  </section>
  <section>
    <h2>Tranh</h2>
    <Poster />
  </section>
</main>

<style>
  main {
    display: grid;
    gap: var(--space-12);
    inline-size: min(100%, 60rem);
    margin-inline: auto;
    padding: var(--space-6);
  }
  section {
    display: grid;
    gap: var(--space-6);
  }
  .answers {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: var(--space-4);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }
</style>
