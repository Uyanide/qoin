import { defineConfig } from "@playwright/test";

const port = 4199;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "chromium",
    // 有显卡就用显卡；没有时 Chromium 会自行退回软件渲染
    launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist"] },
  },
  webServer: {
    command: `pnpm build && pnpm exec vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
  },
});
