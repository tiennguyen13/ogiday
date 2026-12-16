import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'mật khẩu thử nghiệm';

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    // 401 là phản hồi mong đợi khi thử mật khẩu sai.
    if (message.type() === 'error' && !message.text().includes('401')) problems.push(message.text());
  });
});
// Vi phạm CSP và Trusted Types hiện ra như lỗi console.
test.afterEach(() => expect(problems).toEqual([]));

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
}

test('host đặt mật khẩu, đăng xuất và đăng nhập bằng bàn phím', async ({ page }) => {
  await page.goto('/host');
  const heading = page.getByRole('heading', { level: 1 });
  const password = page.getByLabel('Mật khẩu', { exact: true });

  await expect(heading).toHaveText('Đặt mật khẩu chủ phòng');
  await expectAccessible(page);
  await page.screenshot({ path: 'test-results/setup.png' });

  await password.fill('ngắn');
  await password.press('Enter');
  await expect(page.getByText('Mật khẩu cần ít nhất 10 ký tự')).toBeVisible();
  await expect(password).toBeFocused();
  await expectAccessible(page);

  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(heading).toHaveText('Chưa có bộ câu hỏi nào');
  await expect(heading).toBeFocused();
  await expectAccessible(page);
  await page.screenshot({ path: 'test-results/home.png' });

  await page.reload();
  await expect(heading).toHaveText('Chưa có bộ câu hỏi nào');

  await page.getByRole('button', { name: 'Đăng xuất' }).press('Enter');
  await expect(heading).toHaveText('Đăng nhập');

  await password.fill('mật khẩu sai');
  await password.press('Enter');
  await expect(page.getByText('Mật khẩu không đúng')).toBeVisible();
  await expect(password).toBeFocused();
  await page.screenshot({ path: 'test-results/login-error.png' });

  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(heading).toHaveText('Chưa có bộ câu hỏi nào');
});

test('trang người chơi vừa màn hình nhỏ và tải nhẹ', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  let jsBytes = 0;
  page.on('requestfinished', async (request) => {
    if (request.resourceType() === 'script') jsBytes += (await request.sizes()).responseBodySize;
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ô Gì Đây?');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expectAccessible(page);
  await page.screenshot({ path: 'test-results/player.png' });
  expect(jsBytes).toBeGreaterThan(0);
  expect(jsBytes).toBeLessThan(100 * 1024);
});
