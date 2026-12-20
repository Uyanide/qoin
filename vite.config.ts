import { defineConfig } from "vitest/config";

export default defineConfig({
  // 相对路径：产物可以放在任意域名的任意子目录下
  base: "./",
  build: {
    target: "es2022",
    // three 单独成块并按需加载，首屏不被它阻塞
    chunkSizeWarningLimit: 800,
  },
  test: { include: ["tests/unit/**/*.test.ts"] },
});
