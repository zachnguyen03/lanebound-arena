import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Standalone MOBA Exhibition app. Career Manager / fastsim are intentionally not imported.
// Watch's public dir supplies champion portraits and HUD fonts.
export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, "../watch/public"),
  plugins: [react()],
  resolve: {
    alias: {
      "@sim": path.resolve(__dirname, "../../sim"),
      "@data": path.resolve(__dirname, "../../data"),
      "@lanebound/match-presentation": path.resolve(__dirname, "../../packages/match-presentation/src/index.ts"),
    },
  },
  server: { port: 5176, host: "127.0.0.1" },
  preview: { port: 4176, host: "127.0.0.1" },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
});
