import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@engine": fileURLToPath(new URL("../../packages/ludo-engine/dist/index.js", import.meta.url)),
      "@uno-engine": fileURLToPath(new URL("../../packages/uno-engine/dist/index.js", import.meta.url)),
      "@pvp-sdk/guest": fileURLToPath(new URL("./lib/pvp-sdk/guest.ts", import.meta.url)),
      "@pvp-sdk": fileURLToPath(new URL("./lib/pvp-sdk/index.ts", import.meta.url)),
    },
  },
});
