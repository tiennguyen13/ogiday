<script lang="ts">
  import { PASSWORD_MAX, PASSWORD_MIN, type HostSession } from '../../shared/auth.ts';
  import Button from '../ui/Button.svelte';
  import { focusOnMount } from '../ui/focus.ts';
  import Panel from '../ui/Panel.svelte';
  import PasswordField from '../ui/PasswordField.svelte';
  import Poster from '../ui/Poster.svelte';
  import { api } from './api.ts';

  type Props = { mode: 'setup' | 'login'; onsuccess: (session: HostSession) => void };
  let { mode, onsuccess }: Props = $props();

  let password = $state('');
  let error = $state('');
  let busy = $state(false);
  let field: PasswordField;

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !field.check()) return;
    busy = true;
    const result = await api[mode](password);
    busy = false;
    if (result.ok) return onsuccess(result.data);
    error = result.error;
    field.focus();
  }
</script>

<main>
  <div class="art"><Poster /></div>
  <Panel>
    <div class="intro">
      <h1 {@attach focusOnMount}>{mode === 'setup' ? 'Đặt mật khẩu chủ phòng' : 'Đăng nhập'}</h1>
      <p>
        {mode === 'setup'
          ? 'Mật khẩu bảo vệ bộ câu hỏi và quyền điều khiển trận đấu trên máy này.'
          : 'Nhập mật khẩu chủ phòng để quản lý câu hỏi và mở trận.'}
      </p>
    </div>
    <form onsubmit={submit} novalidate>
      <!-- Giúp trình quản lý mật khẩu lưu đúng tài khoản. -->
      <input type="text" name="username" autocomplete="username" value="chu-phong" hidden readonly />
      <PasswordField
        bind:this={field}
        bind:value={password}
        bind:error
        label="Mật khẩu"
        maxlength={PASSWORD_MAX}
        autocomplete={mode === 'setup' ? 'new-password' : 'current-password'}
        {...mode === 'setup' && { hint: `Ít nhất ${PASSWORD_MIN} ký tự.`, minlength: PASSWORD_MIN }}
      />
      <Button type="submit" disabled={busy}>
        {#if busy}Đang kiểm tra…{:else if mode === 'setup'}Lưu mật khẩu{:else}Đăng nhập{/if}
      </Button>
    </form>
  </Panel>
</main>

<style>
  main {
    display: grid;
    align-content: center;
    gap: var(--space-8);
    inline-size: min(100%, 64rem);
    margin-inline: auto;
    padding: var(--space-6);

    @media (width >= 52rem) {
      grid-template-columns: 5fr 6fr;
      align-items: center;
      gap: var(--space-12);
    }
  }
  .art {
    @media (width >= 52rem) {
      --poster-columns: 2;
    }
  }
  .intro {
    display: grid;
    gap: var(--space-3);
  }
  h1 {
    font-size: var(--text-xl);
  }
  form {
    display: grid;
    gap: var(--space-3);
  }
</style>
