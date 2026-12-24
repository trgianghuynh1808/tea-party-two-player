import { defineConfig, devices } from '@playwright/test';
import {
  TEST_CLIENT_PORT,
  TEST_CLIENT_URL,
  TEST_SERVER_PORT,
  TEST_SERVER_URL,
} from './tests/ports';

/* Tests use the base (unscaled) prices; webServer inherits these env vars. */
process.env.PRICE_SCALE ??= '1';
process.env.VITE_PRICE_SCALE ??= '1';

/**
 * Playwright config cho tea-party-two-players
 * - Server (Colyseus + Express): http://localhost:2568, health check tại /health
 * - Client (Vite + Phaser):       http://localhost:5174
 * - Cổng riêng, không dùng lại dev server 2567/5173 của người dùng.
 * - Kết quả test ghi ra test-results/results.json để agent đọc khi fail
 */
export default defineConfig({
  testDir: './tests',

  /* Mỗi test tự tạo phòng riêng và dùng username duy nhất (shop lưu theo username), nên các FILE spec chạy song song được.
     Trong một file các test vẫn chạy tuần tự (fullyParallel: false), vì test 2 người cùng file hay chia sẻ bước dựng.
     Đặt E2E_WORKERS=1 để chạy tuần tự khi cần gỡ lỗi. 4 worker nhanh nhất (~9 phút so với ~25) nhưng khi máy bận
     các test đo khung hình (fishing T27/T30/T31/T50) hay rớt vì thiếu CPU, nên mặc định là 2. */
  fullyParallel: false,
  workers: Number(process.env.E2E_WORKERS ?? 2),

  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,

  /* Game realtime qua WebSocket: cho mỗi test thêm thời gian */
  timeout: 60_000,
  expect: { timeout: 10_000 },

  /* 'list' để đọc trong terminal, 'json' để agent đọc khi test fail */
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/results.json' }],
  ],

  use: {
    baseURL: TEST_CLIENT_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    /* Khớp kích thước world 960x600 của game, chừa chỗ cho DOM overlay */
    viewport: { width: 1280, height: 800 },
  },

  /* Chỉ Chromium trong giai đoạn phát triển */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],

  /* Bật server test rồi client test trên cổng riêng (2568/5174).
     Không dùng lại dev server của người dùng (2567/5173). */
  webServer: [
    {
      /* The e2e event config (EVENTS_RECORD below) starts empty, even if an earlier run was killed half way. */
      command: `node -e "fs.rmSync('server/data/events/e2e.json', { force: true })" && npm run dev:server`,
      url: `${TEST_SERVER_URL}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      /* The admin API + /portal only exist when ADMIN_TOKEN is set; the admin-portal spec relies on it.
         FISH_SECONDS/FISH_TEST/DEBUG_WARP make fishing sessions short, deterministic and warpable for the
         fishing spec. Spread process.env (Playwright replaces the whole environment, which would drop PATH). */
      env: {
        ...process.env,
        ADMIN_TOKEN: 'test-admin-token',
        PORT: String(TEST_SERVER_PORT),
        FISH_SECONDS: '20',
        FISH_TEST: '1',
        DEBUG_WARP: '1',
        /* Seasonal events start off (gift money and snow would disturb the other specs) and live in their own record. */
        EVENTS_DEFAULT: 'off',
        EVENTS_RECORD: 'e2e',
      },
    },
    {
      command: 'npm run dev:client',
      url: TEST_CLIENT_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        CLIENT_PORT: String(TEST_CLIENT_PORT),
        VITE_SERVER_URL: TEST_SERVER_URL,
      },
    },
  ],
});
