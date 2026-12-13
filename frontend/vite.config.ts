import path from "node:path";
import pandacss from "@pandacss/vite";
import solid from "@solidjs/vite-plugin";
import wails from "@wailsio/runtime/plugins/vite";
import { defineConfig } from "vite-plus";

const frontendDir = import.meta.dirname;
const isTest = Boolean(process.env.VITEST);

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
  },
  resolve: {
    alias: {
      "styled-system": path.resolve(frontendDir, "styled-system"),
    },
  },
  plugins: [
    pandacss({
      configPath: "panda.config.ts",
      cwd: frontendDir,
    }),
    solid(),
    ...(!isTest ? [wails(path.resolve(frontendDir, "bindings"))] : []),
  ],
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
  fmt: {
    ignorePatterns: ["dist/**", "bindings/**", "styled-system/**"],
  },
  lint: {
    ignorePatterns: ["dist/**", "bindings/**", "styled-system/**"],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
});
