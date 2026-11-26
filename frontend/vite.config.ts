import path from "node:path";
import pandacss from "@pandacss/dev/postcss";
import wails from "@wailsio/runtime/plugins/vite";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

const frontendDir = import.meta.dirname;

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
  css: {
    postcss: {
      plugins: [
        pandacss({
          configPath: "panda.config.ts",
          cwd: frontendDir,
        }),
      ],
    },
  },
  plugins: [solid(), wails(path.resolve(frontendDir, "bindings"))],
});
