import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = 3210;

// Mỗi lần chạy dùng một trình duyệt, vì test cần server mới tinh: BROWSER=webkit pnpm test:e2e
const browser = process.env.BROWSER === 'webkit' ? 'webkit' : 'chromium';

export default defineConfig({
  testDir: 'tests/e2e',
  // Mọi test dùng chung một server và một mật khẩu host.
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  projects: [
    { name: browser, use: devices[browser === 'webkit' ? 'Desktop Safari' : 'Desktop Chrome'] },
  ],
  webServer: {
    command: 'node src/server/main.ts',
    url: `http://localhost:${port}/api/health`,
    env: { PORT: String(port), DATA_DIR: mkdtempSync(join(tmpdir(), 'quiz-e2e-')) },
  },
});
