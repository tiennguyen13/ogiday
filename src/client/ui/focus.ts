/** Gắn vào tiêu đề của màn hình mới để trình đọc màn hình biết nội dung đã đổi. */
export function focusOnMount(node: HTMLElement): void {
  node.tabIndex = -1;
  node.focus({ preventScroll: true });
}
