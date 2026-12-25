<script lang="ts">
  import { DEFAULT_SETTINGS, SETTING_CHOICES, type GameSettings } from '../../shared/game.ts';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';

  type Props = {
    settings: GameSettings;
    error: string;
    onsave: (settings: GameSettings) => Promise<boolean>;
  };
  let { settings, error, onsave }: Props = $props();

  const id = $props.id();
  let dialog: Dialog;
  /** Bản nháp: chỉ gửi đi khi bấm "Áp dụng". Được chép lại mỗi lần mở. */
  let draft = $state<GameSettings>({ ...DEFAULT_SETTINGS });

  /** `error` dùng chung cho mọi lệnh của host, nên chỉ hiện khi chính bảng này bị từ chối. */
  let failed = $state(false);

  export function open(): void {
    failed = false;
    draft = { ...settings };
    dialog.open();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    failed = !(await onsave($state.snapshot(draft)));
    if (!failed) dialog.close();
  }

  const timeLabel = (value: GameSettings['timeLimit']) =>
    value === 'quiz' ? 'Theo từng câu hỏi' : value === 'none' ? 'Không giới hạn' : `${value} giây`;
</script>

{#snippet seconds(
  key: 'introSeconds' | 'revealSeconds' | 'leaderboardSeconds',
  legend: string,
)}
  <fieldset>
    <legend>{legend}</legend>
    <div class="choices">
      {#each SETTING_CHOICES[key] as value (value)}
        <label class="chip">
          <input type="radio" name="{id}-{key}" {value} bind:group={draft[key]} />
          {value} giây
        </label>
      {/each}
    </div>
  </fieldset>
{/snippet}

{#snippet toggle(
  key: 'autoAdvance' | 'showLeaderboard' | 'shuffleQuestions' | 'shuffleOptions',
  label: string,
  hint?: string,
)}
  <div class="toggle">
    <input
      type="checkbox"
      id="{id}-{key}"
      bind:checked={draft[key]}
      aria-describedby={hint && `${id}-${key}-hint`}
    />
    <label for="{id}-{key}">{label}</label>
    {#if hint}<p id="{id}-{key}-hint">{hint}</p>{/if}
  </div>
{/snippet}

<Dialog bind:this={dialog} title="Cài đặt trận">
  <form onsubmit={submit}>
    <div class="field">
      <label for="{id}-time">Thời gian trả lời</label>
      <select id="{id}-time" bind:value={draft.timeLimit}>
        {#each SETTING_CHOICES.timeLimit as value (value)}
          <option {value}>{timeLabel(value)}</option>
        {/each}
      </select>
    </div>
    {@render seconds('introSeconds', 'Đếm ngược trước mỗi câu')}

    {@render toggle('showLeaderboard', 'Hiện bảng xếp hạng sau mỗi câu')}
    {@render toggle(
      'autoAdvance',
      'Tự chuyển câu',
      'Tắt thì bạn tự bấm để sang màn hình tiếp theo.',
    )}
    {#if draft.autoAdvance}
      {@render seconds('revealSeconds', 'Hiện đáp án trong')}
      {#if draft.showLeaderboard}
        {@render seconds('leaderboardSeconds', 'Hiện bảng xếp hạng trong')}
      {/if}
    {/if}

    {@render toggle('shuffleQuestions', 'Trộn thứ tự câu hỏi')}
    {@render toggle('shuffleOptions', 'Trộn thứ tự đáp án', 'Câu đúng/sai giữ nguyên thứ tự.')}

    <p class="error" role="alert">{failed ? error : ''}</p>
    <div class="actions">
      <Button variant="plain" onclick={() => dialog.close()}>Hủy</Button>
      <Button type="submit">Áp dụng</Button>
    </div>
  </form>
</Dialog>

<style>
  form {
    display: grid;
    gap: var(--space-4);
  }
  .field {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }
  .field label,
  legend,
  .toggle label {
    font-weight: 600;
  }
  fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-block-end: var(--space-2);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .chip {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 3rem;
    padding-inline: var(--space-4);
    border: var(--line);
    border-radius: var(--radius);
    cursor: pointer;

    &:has(:checked) {
      background: var(--sun);
      font-weight: 600;
    }
    &:has(:focus-visible) {
      outline: 0.2rem solid var(--ink);
      outline-offset: 0.2rem;
    }
    & input:focus-visible {
      outline: none;
    }
  }
  input {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
    flex: none;
  }
  .toggle {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    column-gap: var(--space-3);

    & label {
      padding-block: var(--space-2);
      cursor: pointer;
    }
    & p {
      grid-column: 2;
      color: var(--ink-soft);
      font-size: var(--text-s);
    }
  }
  .error {
    color: var(--wrong);
    font-weight: 600;

    &:empty {
      display: none;
    }
  }
  /* Luôn thấy nút, kể cả khi màn hình thấp và nội dung phải cuộn. */
  .actions {
    position: sticky;
    inset-block-end: calc(-1 * var(--dialog-padding));
    margin-block-end: calc(-1 * var(--dialog-padding));
    padding-block: var(--space-4) var(--dialog-padding);
    background: var(--surface);
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: var(--space-4);
    /*
     * Hàng nút che phần cuối nội dung khi màn hình thấp. Bóng phía trên báo còn nội dung bên
     * dưới, mờ dần khi cuộn tới cuối. Nội dung vừa khít thì không cuộn được và không có bóng.
     */
    animation: more-below linear both reverse;
    animation-timeline: scroll();
    animation-range: calc(100% - 2rem) 100%;
  }
  @keyframes more-below {
    to {
      box-shadow: 0 -0.75rem 0.75rem -0.75rem color-mix(in oklab, var(--ink), transparent 60%);
    }
  }
</style>
