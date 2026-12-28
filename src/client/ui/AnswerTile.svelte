<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import type { AnswerColor } from './answers.ts';
  import Shape from './Shape.svelte';

  type Props = HTMLButtonAttributes & {
    color: AnswerColor;
    label: string;
    /** Phím chọn nhanh, ví dụ "1". Chỉ hiện khi dùng chuột, vì điện thoại không có bàn phím. */
    shortcut?: string;
  };
  let { color, label, shortcut, ...rest }: Props = $props();
</script>

<button type="button" class={color} aria-keyshortcuts={shortcut} {...rest}>
  <span class="shape"><Shape {color} /></span>
  <span class="label">{label}</span>
  <!-- Trình đọc màn hình đã nghe phím qua aria-keyshortcuts, nên không đọc lặp lại. -->
  {#if shortcut}<kbd aria-hidden="true">{shortcut}</kbd>{/if}
</button>

<style>
  button {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    inline-size: 100%;
    min-block-size: var(--tile-min, 5rem);
    padding: var(--tile-padding, var(--space-2) var(--space-4));
    border: var(--line);
    border-radius: var(--radius);
    background: var(--tile);
    color: var(--ink);
    font: 700 var(--tile-text, var(--text-l)) / 1.25 var(--font-display);
    text-align: start;
    box-shadow: var(--lift) var(--lift) 0 var(--ink);
    cursor: pointer;
    touch-action: manipulation;
    transition:
      translate var(--press),
      box-shadow var(--press);

    /* Chuột: ô nổi lên thêm một chút. Không áp khi đang nhấn, để nhấn vẫn thấy lún xuống. */
    @media (hover: hover) {
      &:hover:not(:active, :disabled, [aria-pressed='true']) {
        translate: calc(var(--lift) / -2) calc(var(--lift) / -2);
        box-shadow: calc(var(--lift) * 1.5) calc(var(--lift) * 1.5) 0 var(--ink);
      }
    }
    &:is(:active:not(:disabled), [aria-pressed='true']) {
      translate: var(--lift) var(--lift);
      box-shadow: 0 0 0 var(--ink);
    }
    &[aria-pressed='true'] {
      outline: 0.25rem solid var(--ink);
      outline-offset: 0.15rem;
    }
    &:disabled:not([aria-pressed='true']) {
      --tile: var(--surface);
      border-style: dashed;
      box-shadow: none;
      cursor: default;
    }
    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  }
  span {
    min-inline-size: 0;
  }
  .label {
    flex: 1;
  }
  .shape {
    flex: none;
    font-size: var(--shape-size, 2.5rem);
  }
  kbd {
    display: none;
    flex: none;
    place-items: center;
    min-inline-size: 2em;
    aspect-ratio: 1;
    border: 0.15rem solid var(--ink);
    border-radius: calc(var(--radius) / 2);
    background: color-mix(in oklab, var(--surface), transparent 30%);
    font: 800 var(--text-m) / 1 var(--font-display);
    font-variant-numeric: tabular-nums;

    /* Chỉ khi có chuột và bàn phím: trên điện thoại, nhãn này chỉ chiếm chỗ. */
    @media (hover: hover) and (pointer: fine) {
      display: grid;
    }
  }
  button:disabled:not([aria-pressed='true']) kbd {
    opacity: 0.5;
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
