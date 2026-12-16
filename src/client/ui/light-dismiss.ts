/** Safari chưa hỗ trợ `closedby="any"`, nên tự đóng khi bấm ra ngoài hộp thoại. */
export function lightDismiss(dialog: HTMLDialogElement): (() => void) | undefined {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const onClick = (event: MouseEvent) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside =
      box.top <= event.clientY &&
      event.clientY <= box.bottom &&
      box.left <= event.clientX &&
      event.clientX <= box.right;
    if (!inside) dialog.close();
  };
  dialog.addEventListener('click', onClick);
  return () => dialog.removeEventListener('click', onClick);
}
