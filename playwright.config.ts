import { defineConfig, devices } from '@playwright/test';

// Đổi cổng khi chạy song song nhiều bản checkout: E2E_PORT=3220 pnpm test:e2e
const port = Number(process.env.E2E_PORT ?? 3210);

// Mỗi lần chạy dùng một trình duyệt, vì test cần server mới tinh: BROWSER=webkit pnpm test:e2e
const DEVICES = {
  chromium: 'Desktop Chrome',
  firefox: 'Desktop Firefox',
  webkit: 'Desktop Safari',
} as const;
const browser = (process.env.BROWSER ?? 'chromium') as keyof typeof DEVICES;
if (!(browser in DEVICES)) throw new Error(`BROWSER không hợp lệ: ${browser}`);

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: `test-results/${browser}-${port}`,
  // Playwright 1.66 trên WebKit thỉnh thoảng giao chuột với tọa độ ngang sai, làm khoảng 1/100
  // lần chạy bấm trượt. Cho chạy lại một lần; báo cáo vẫn ghi test đó là "flaky".
  retries: browser === 'webkit' ? 1 : 0,
  // Mọi test dùng chung một server và một mật khẩu host.
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  projects: [
    { name: browser, use: devices[DEVICES[browser]] },
  ],
  webServer: {
    command: 'node tests/e2e/server.ts',
    url: `http://localhost:${port}/api/health`,
    env: { PORT: String(port) },
    // Mặc định Playwright giết thẳng server; SIGTERM cho script kịp xóa dữ liệu test.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
