import { expect, test } from '@playwright/test';
import { expectAccessible, PASSWORD, shot, watchProblems } from './host.ts';

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  watchProblems(page, problems);
});
test.afterEach(() => expect(problems).toEqual([]));

test('host đặt mật khẩu, đăng xuất và đăng nhập bằng bàn phím', async ({ page }) => {
  await page.goto('/host');
  const heading = page.getByRole('heading', { level: 1 });
  const password = page.getByLabel('Mật khẩu', { exact: true });

  await expect(heading).toHaveText('Đặt mật khẩu chủ phòng');
  await expectAccessible(page);
  await shot(page, 'setup');

  await password.fill('ngắn');
  await password.press('Enter');
  await expect(page.getByText('Mật khẩu cần ít nhất 10 ký tự')).toBeVisible();
  await expect(password).toBeFocused();
  await expectAccessible(page);

  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(heading).toHaveText('Bộ câu hỏi');
  await expect(heading).toBeFocused();
  await expectAccessible(page);
  await shot(page, 'home');

  await page.reload();
  await expect(heading).toHaveText('Bộ câu hỏi');

  await page.getByRole('button', { name: 'Đăng xuất' }).press('Enter');
  await expect(heading).toHaveText('Đăng nhập');

  await password.fill('mật khẩu sai');
  await password.press('Enter');
  await expect(page.getByText('Mật khẩu không đúng')).toBeVisible();
  await expect(password).toBeFocused();
  await shot(page, 'login-error');

  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(heading).toHaveText('Bộ câu hỏi');
});

test('trang người chơi vừa màn hình nhỏ và tải nhẹ', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  let jsBytes = 0;
  page.on('requestfinished', async (request) => {
    if (request.resourceType() === 'script') jsBytes += (await request.sizes()).responseBodySize;
  });
  let sockets = 0;
  page.on('websocket', () => (sockets += 1));
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ô Gì Đây?');
  // Chỉ kết nối khi bấm "Vào chơi", để trang mở sẵn không chiếm chỗ trên server.
  expect(sockets).toBe(0);
  await expect(page.getByText('Mất kết nối')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expectAccessible(page);
  await shot(page, 'player');
  expect(jsBytes).toBeGreaterThan(0);
  expect(jsBytes).toBeLessThan(100 * 1024);
});
