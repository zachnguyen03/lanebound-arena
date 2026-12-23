import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

// Watch's public dir supplies champion portraits and HUD fonts.
const PUBLIC_DIR = path.resolve(__dirname, "../watch/public");

const SHIPPED = [
  /^hud\/fonts\/[^/]+\.(ttf|txt)$/, // CSS @font-face, plus the font licences
  /^champions\/[^/]+\/portrait\.png$/,
];

/** Whether MOBA mode can ask for this file (path relative to the public dir, either separator). */
export function shipsInMobaBuild(file: string): boolean {
  return SHIPPED.some((pattern) => pattern.test(file.replaceAll("\\", "/")));
}

export function copyShipped(from: string, to: string): void {
  for (const file of readdirSync(from, { recursive: true, encoding: "utf8" })) {
    if (!shipsInMobaBuild(file)) continue;
    mkdirSync(path.dirname(path.join(to, file)), { recursive: true });
    // copyFileSync follows links; cpSync would leave a link that points out of the build.
    copyFileSync(path.join(from, file), path.join(to, file));
  }
}

// The public dir also holds Watch's card art, preview GIFs and other modes, so the build copies
// only what matches. The dev server still serves all of it.
const copyMobaPublicFiles: Plugin = {
  name: "moba-public-files",
  apply: "build",
  writeBundle({ dir }) {
    copyShipped(PUBLIC_DIR, dir!);
  },
};

// Standalone MOBA Exhibition app. Career Manager / fastsim are intentionally not imported.
export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: PUBLIC_DIR,
  plugins: [react(), copyMobaPublicFiles],
  resolve: {
    alias: {
      "@sim": path.resolve(__dirname, "../../sim"),
      "@data": path.resolve(__dirname, "../../data"),
      "@lanebound/match-presentation": path.resolve(__dirname, "../../packages/match-presentation/src/index.ts"),
    },
  },
  server: { port: 5176, host: "127.0.0.1" },
  preview: { port: 4176, host: "127.0.0.1" },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, copyPublicDir: false },
});
