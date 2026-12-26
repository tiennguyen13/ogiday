import AxeBuilder from '@axe-core/playwright';
import { io } from 'socket.io-client';
import type { Ack, HostState } from '../../src/shared/game.ts';
import { test as base, devices, expect, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';

export const PASSWORD = 'mật khẩu thử nghiệm';

type Fixtures = {
  newPhone: (options?: { desktop?: boolean }) => Promise<Page>;
  endRoom: undefined;
};

function phone(browserName: string): BrowserContextOptions {
  if (browserName === 'webkit') return devices['iPhone 15'];
  if (browserName === 'chromium') return devices['Pixel 7'];
  // Firefox không giả lập được `isMobile`, nên chỉ lấy cỡ màn hình và cảm ứng.
  const { viewport, hasTouch } = devices['Pixel 7'];
  return { viewport, hasTouch };
}

/** `newPhone` mở một điện thoại riêng và tự đóng sau test, để các test sau không bị chậm dần. */
export const test = base.extend<Fixtures>({
  newPhone: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async ({ desktop = false } = {}) => {
      const context = await browser.newContext(desktop ? {} : phone(browser.browserType().name()));
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
  // Mọi test dùng chung một server. Test lỗi giữa trận để lại phòng mở, làm test sau lỗi theo,
  // nên luôn đóng phòng sau mỗi test.
  endRoom: [
    async ({ baseURL }, use) => {
      await use(undefined);
      if (baseURL) await endOpenRoom(baseURL);
    },
    { auto: true },
  ],
});

/**
 * Đóng phòng còn mở. Chỉ bỏ qua khi chắc chắn không có phòng (server chưa đặt mật khẩu, hoặc
 * chưa mở phòng nào); mọi trường hợp khác đều báo lỗi để thấy ngay vì sao phòng có thể còn sót.
 */
/**
 * Hạn cho mỗi bước dọn phòng. Trên máy có phần mềm lọc mạng, mỗi kết nối LAN đóng lại có thể
 * chặn server khoảng một giây, và cuối test thường có vài điện thoại cùng đóng.
 */
const TEARDOWN_MS = 15_000;

async function endOpenRoom(base: string): Promise<void> {
  const session = await fetch(`${base}/api/host/session`, {
    headers: { connection: 'close' },
    signal: AbortSignal.timeout(TEARDOWN_MS),
  });
  if (!session.ok) throw new Error(`Dọn phòng: không đọc được phiên host (${session.status}).`);
  if (!((await session.json()) as { configured: boolean }).configured) return;

  const login = await fetch(`${base}/api/host/login`, {
    method: 'POST',
    headers: { origin: base, connection: 'close' },
    body: JSON.stringify({ password: PASSWORD }),
    signal: AbortSignal.timeout(TEARDOWN_MS),
  });
  if (!login.ok) throw new Error(`Dọn phòng: đăng nhập lỗi ${login.status} ${await login.text()}`);
  const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
  const socket = io(`${base}/host`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { origin: base, cookie },
  });
  try {
    // Server gửi trạng thái ngay khi host kết nối: null nghĩa là không có phòng nào mở.
    const state = await new Promise<HostState | null>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Dọn phòng: không nhận được trạng thái phòng.')), TEARDOWN_MS);
      socket.once('state', (value: HostState | null) => {
        clearTimeout(timer);
        resolve(value);
      });
      socket.once('connect_error', (error) => {
        clearTimeout(timer);
        reject(new Error(`Dọn phòng: không kết nối được (${error.message}).`));
      });
    });
    if (state === null) return;
    const ack: Ack = await socket.timeout(TEARDOWN_MS).emitWithAck('command', { type: 'end', roomId: state.roomId });
    if (!ack.ok) throw new Error(`Dọn phòng: lệnh kết thúc bị từ chối (${ack.error}).`);
  } finally {
    socket.disconnect();
  }
}

/** Gom lỗi script và lỗi console. Vi phạm CSP và Trusted Types cũng hiện ra ở đây. */
export function watchProblems(page: Page, problems: string[]): void {
  // Firefox tự ghi dòng này khi rời trang ngay sau lúc gửi form mật khẩu; không phải từ app.
  const firefoxNoise = 'InvalidStateError: Navigated away from page';
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    // 401 là phản hồi mong đợi khi thử mật khẩu sai.
    const ignored = message.text().includes('401') || message.text().includes(firefoxNoise);
    if (message.type() === 'error' && !ignored) problems.push(message.text());
  });
}

export async function expectAccessible(page: Page): Promise<void> {
  // axe đo màu đã tính cả opacity, nên đo giữa lúc một phần tử đang hiện dần sẽ ra chữ nhạt.
  // Chỉ đợi hiệu ứng ngắn sắp xong; đồng hồ đếm ngược chạy hàng chục giây thì bỏ qua.
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().flatMap((animation) => {
        const { endTime, localTime } = animation.effect?.getComputedTiming() ?? {};
        const remaining = Number(endTime) - Number(localTime ?? 0);
        if (animation.playState !== 'running' || !Number.isFinite(remaining) || remaining > 1000) return [];
        return [animation.finished.then(() => undefined, () => undefined)];
      }),
    ),
  );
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
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bộ câu hỏi');
}

/**
 * Chụp ảnh để xem bằng mắt. Bỏ qua trên WebKit, vì ở đó Playwright chèn một thẻ style
 * khi chụp và bị CSP của app chặn, làm test báo lỗi nhầm.
 */
export async function shot(page: Page, name: string): Promise<void> {
  if (page.context().browser()?.browserType().name() === 'webkit') return;
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}
