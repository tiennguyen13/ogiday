<script lang="ts">
  import type { QuestionImage } from '../../shared/game.ts';
  import { ALT_MAX, IMAGE_MAX_BYTES } from '../../shared/quiz.ts';
  import Button from '../ui/Button.svelte';
  import Field from '../ui/Field.svelte';
  import FileDrop from '../ui/FileDrop.svelte';
  import { api } from './api.ts';

  let { image = $bindable() }: { image: QuestionImage | null } = $props();

  let busy = $state(false);
  let error = $state('');

  async function upload(file: File) {
    error = '';
    if (file.size > IMAGE_MAX_BYTES) {
      error = 'Ảnh lớn quá 5 MB. Hãy chọn ảnh nhỏ hơn.';
      return;
    }
    busy = true;
    const result = await api.uploadImage(file);
    busy = false;
    if (result.ok) image = { id: result.data.id, alt: '' };
    else error = result.error;
  }
</script>

<div class="image">
  {#if image}
    {const current = $derived(image)}
    <img src="/media/{image.id}.webp" alt={image.decorative ? '' : image.alt || 'Ảnh của câu hỏi, chưa có mô tả'} />
    <div class="side">
      <label class="decorative">
        <input type="checkbox" checked={current.decorative ?? false} onchange={(event) => {
          image = { id: current.id, alt: current.alt, ...(event.currentTarget.checked && { decorative: true }) };
        }} />
        Ảnh chỉ để trang trí
      </label>
      {#if !current.decorative}
        <Field
          label="Mô tả ảnh"
          hint="Cho người không nhìn thấy ảnh. Đừng để lộ đáp án."
          error={current.alt.trim() ? '' : 'Hãy mô tả ảnh trước khi mở phòng.'}
        >
          {#snippet children({ id, describedBy, invalid })}
            <input
              {id}
              name="alt"
              bind:value={current.alt}
              maxlength={ALT_MAX}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              autocomplete="off"
            />
          {/snippet}
        </Field>
      {/if}
      <Button variant="plain" onclick={() => (image = null)}>Bỏ ảnh</Button>
    </div>
  {:else}
    <FileDrop
      label="Ảnh (không bắt buộc)"
      hint="Chọn hoặc kéo ảnh JPG, PNG, WebP vào đây, tối đa 5 MB."
      accept="image/jpeg,image/png,image/webp"
      onfile={upload}
    />
  {/if}
  <p role="status">{busy ? 'Đang tải ảnh lên…' : ''}</p>
  <p class="error" role="alert">{error}</p>
</div>

<style>
  .image {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-3);

    &:has(img) {
      @media (width >= 40rem) {
        grid-template-columns: 14rem minmax(0, 1fr);
      }
    }
  }
  img {
    inline-size: 100%;
    block-size: 10rem;
    object-fit: contain;
    border: var(--line);
    border-radius: var(--radius);
    background: var(--paper);
  }
  .side {
    display: grid;
    align-content: start;
    justify-items: start;
    gap: var(--space-2);

    & > :global(.field) {
      inline-size: 100%;
    }
  }
  .decorative {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  p:empty {
    display: none;
  }
  .error {
    color: var(--wrong);
    font-weight: 600;
  }
</style>
