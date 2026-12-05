import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// GramJS писался под Node, поэтому в браузере ему нужны полифилы buffer/os/util и т.д.
// BASE_PATH задаётся при сборке для GitHub Pages (сайт живёт в подпапке /glassgram/).
export default defineConfig({
  base: process.env.BASE_PATH || "/",
  plugins: [nodePolyfills({ globals: { Buffer: true, process: true, global: true } })],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
});
