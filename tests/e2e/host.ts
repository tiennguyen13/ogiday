import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'mật khẩu thử nghiệm';

/** Gom lỗi script và lỗi console. Vi phạm CSP và Trusted Types cũng hiện ra ở đây. */
export function watchProblems(page: Page, problems: string[]): void {
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    // 401 là phản hồi mong đợi khi thử mật khẩu sai.
    if (message.type() === 'error' && !message.text().includes('401')) problems.push(message.text());
  });
}

export async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
}

/** Đăng nhập, hoặc đặt mật khẩu nếu server còn mới. */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/host');
  const password = page.getByLabel('Mật khẩu', { exact: true });
  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mở phòng chơi');
}

/**
 * Chụp ảnh để xem bằng mắt. Bỏ qua trên WebKit, vì ở đó Playwright chèn một thẻ style
 * khi chụp và bị CSP của app chặn, làm test báo lỗi nhầm.
 */
export async function shot(page: Page, name: string): Promise<void> {
  if (page.context().browser()?.browserType().name() === 'webkit') return;
  await page.screenshot({ path: `test-results/${name}.png` });
}
