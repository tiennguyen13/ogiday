<script lang="ts">
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';

  type Props = { title: string; message: string; action: string; cancel?: string; onconfirm: () => void };
  let { title, message, action, cancel = 'Hủy', onconfirm }: Props = $props();

  let dialog: Dialog;
  export const open = () => dialog.open();
</script>

<Dialog bind:this={dialog} {title}>
  <p>{message}</p>
  <div>
    <Button variant="plain" onclick={() => dialog.close()}>{cancel}</Button>
    <Button
      onclick={() => {
        dialog.close();
        onconfirm();
      }}>{action}</Button
    >
  </div>
</Dialog>

<style>
  div {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: var(--space-4);
  }
</style>
