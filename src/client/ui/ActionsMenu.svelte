<script lang="ts">
  import type { Snippet } from 'svelte';

  let { label, children }: { label: string; children: Snippet<[close: () => void]> } = $props();
  const id = $props.id();
  let trigger: HTMLButtonElement;
  let panel: HTMLDivElement;

  /*
   * Nhóm thao tác "⋯" là popover: trình duyệt tự đóng khi bấm ra ngoài hoặc nhấn Esc và trả
   * focus về nút. Không đóng theo focusout, vì Safari không focus nút khi bấm chuột nên nhóm
   * sẽ đóng trước khi lệnh kịp chạy.
   */
  const anchored = CSS.supports('position-area: block-end');

  /** Trình duyệt chưa có anchor positioning: đặt nhóm thao tác ngay dưới nút, lật lên nếu tràn. */
  function placeActions(event: ToggleEvent & { currentTarget: HTMLElement }) {
    if (anchored || event.newState !== 'open') return;
    const panel = event.currentTarget;
    const trigger = panel.previousElementSibling?.getBoundingClientRect();
    if (!trigger) return;
    const gap = 8;
    const below = trigger.bottom + gap + panel.offsetHeight <= innerHeight;
    panel.style.top = `${below ? trigger.bottom + gap : Math.max(gap, trigger.top - gap - panel.offsetHeight)}px`;
    panel.style.left = `${Math.max(gap, Math.min(trigger.left, innerWidth - gap - panel.offsetWidth))}px`;
  }

  function close(): void {
    panel.hidePopover();
    trigger.focus();
  }
</script>

<button
  type="button"
  class="more-trigger"
  popovertarget={id}
  aria-label={label}
  bind:this={trigger}
  onclick={() => trigger.focus({ preventScroll: true })}
>
  <span aria-hidden="true">⋯</span>
</button>
<!-- Đặt ngay sau nút mở để trình duyệt không thêm mô tả chứa cả nhóm thao tác. -->
<div {id} class="more" popover="auto" ontoggle={placeActions} bind:this={panel}>
  {@render children(close)}
</div>

<style>
  .more-trigger {
    display: grid;
    place-items: center;
    min-inline-size: 3rem;
    min-block-size: 3rem;
    padding: 0;
    border: var(--border-soft);
    border-radius: var(--radius);
    background: var(--surface);
    color: inherit;
    cursor: pointer;
    font: inherit;
    font-size: var(--text-xl);
    line-height: 1;
  }
  .more {
    gap: var(--space-1);
    min-inline-size: 8rem;
    padding: var(--space-2);
    border: var(--border-soft);
    border-radius: var(--radius);
    background: var(--surface-raised);
    color: var(--ink);
    box-shadow: var(--shadow-soft);

    /* Popover đóng thì UA ẩn đi; chỉ đổi kiểu hiển thị khi đang mở. */
    &:popover-open {
      display: grid;
    }
  }
  /* Bám ngay dưới nút "⋯", tự lật khi chạm mép màn hình. */
  @supports (position-area: block-end) {
    .more {
      inset: auto;
      margin: 0;
      margin-block-start: var(--space-2);
      position-area: block-end span-inline-end;
      position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    }
  }
  /* Chưa có anchor positioning: script đặt tọa độ lúc mở. */
  @supports not (position-area: block-end) {
    .more {
      position: fixed;
      inset: auto;
      margin: 0;
    }
  }
</style>
