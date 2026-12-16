<script lang="ts">
  type Props = { label: string; hint: string; accept: string; onfile: (file: File) => void };
  let { label, hint, accept, onfile }: Props = $props();

  const id = $props.id();
  let over = $state(false);

  function drop(event: DragEvent) {
    event.preventDefault();
    over = false;
    const file = event.dataTransfer?.files[0];
    if (file) onfile(file);
  }

  function pick(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    // Xóa giá trị để chọn lại đúng file đó sau khi sửa vẫn kích hoạt sự kiện.
    event.currentTarget.value = '';
    if (file) onfile(file);
  }
</script>

<!-- Ô nhập file thật vẫn dùng được bằng bàn phím; kéo thả chỉ là cách làm thêm. -->
<div
  class={['drop', over && 'over']}
  role="presentation"
  ondragover={(e) => {
    e.preventDefault();
    over = true;
  }}
  ondragleave={() => (over = false)}
  ondrop={drop}
>
  <span id="{id}-label" class="label">{label}</span>
  <input
    {id}
    class="sr-only"
    type="file"
    {accept}
    aria-labelledby="{id}-label"
    aria-describedby="{id}-hint"
    onchange={pick}
  />
  <label for={id}>Chọn file</label>
  <p id="{id}-hint">{hint}</p>
</div>

<style>
  .drop {
    position: relative;
    display: grid;
    justify-items: start;
    gap: var(--space-2);
    padding: var(--space-4);
    border: 0.15rem dashed var(--ink);
    border-radius: var(--radius);

    &.over {
      background: var(--sun);
    }
  }
  .label {
    font-weight: 600;
  }
  label {
    display: inline-flex;
    align-items: center;
    min-block-size: 3rem;
    padding-inline: var(--space-6);
    border: var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: var(--paper);
    }
    input:focus-visible + & {
      outline: 0.2rem solid var(--ink);
      outline-offset: 0.2rem;
    }
  }
  p {
    color: var(--ink-soft);
    font-size: var(--text-s);
  }
  .over p {
    color: inherit;
  }
</style>
