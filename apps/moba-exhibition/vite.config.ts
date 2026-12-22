import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, readdirSync } from "node:fs";
import path from "node:path";
import { AUTHORED_SKILL_VFX } from "../../packages/match-presentation/src/skill-vfx-recipes";

// Watch's public dir supplies champion portraits, effect art and HUD fonts.
const PUBLIC_DIR = path.resolve(__dirname, "../watch/public");

/** Effect names the shared skill recipes use; those with strips have a vfx/<name>/ folder. */
const EFFECTS = new Set(
  Object.values(AUTHORED_SKILL_VFX).flatMap((kit) =>
    Object.values(kit).flatMap((fx) => [fx.projectile, fx.smear, fx.groundFx, ...(fx.impact ?? [])]),
  ),
);
const EFFECT_STRIP = /^champions\/[^/]+\/vfx\/([^/]+)\/(?:\1-timing\.json|[^/]+-(?:blue|red)-[12]x\.png)$/;
const SHIPPED = [
  /^hud\/fonts\/[^/]+\.(ttf|txt)$/, // CSS @font-face, plus the font licences
  /^champions\/[^/]+\/(portrait\.png|mini-25d(-poses)?\.png|atlas\.json)$/,
  /^champions\/[^/]+\/vfx\/[^/]+\.png$/, // atlas and curated effect sprites
];

/** Whether MOBA mode can ask for this file (path relative to the public dir, "/" separated). */
export function shipsInMobaBuild(file: string): boolean {
  const effect = EFFECT_STRIP.exec(file)?.[1];
  return effect ? EFFECTS.has(effect) : SHIPPED.some((pattern) => pattern.test(file));
}

// The public dir also holds Watch's card art, preview GIFs and other modes, so the build copies
// only what matches. The dev server still serves all of it.
const copyMobaPublicFiles: Plugin = {
  name: "moba-public-files",
  apply: "build",
  writeBundle({ dir }) {
    for (const file of readdirSync(PUBLIC_DIR, { recursive: true, encoding: "utf8" })) {
      if (shipsInMobaBuild(file.split(path.sep).join("/"))) cpSync(path.join(PUBLIC_DIR, file), path.join(dir!, file));
    }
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
