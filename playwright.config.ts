import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5214',
    reducedMotion: 'reduce',
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: {
      // ANGLE=metal (or gl, d3d11) runs on the real GPU; the default is software rendering.
      args: process.env.ANGLE
        ? [`--use-angle=${process.env.ANGLE}`, '--ignore-gpu-blocklist', '--disable-gpu-compositing', '--disable-accelerated-2d-canvas']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 900, height: 600 } },
    },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5214 --strictPort',
    url: 'http://127.0.0.1:5214/',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
