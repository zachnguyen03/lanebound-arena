import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";
import path from "node:path";

/** Remove Watch-only assets copied from ../watch/public that Manager never loads. */
function trimManagerPublicAssets(): Plugin {
  const distDir = path.resolve(__dirname, "dist");
  const walkAndRemove = (dir: string, shouldDelete: (relPosix: string) => boolean) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkAndRemove(full, shouldDelete);
      } else {
        const rel = path.relative(distDir, full).split(path.sep).join("/");
        if (shouldDelete(rel)) fs.rmSync(full, { force: true });
      }
    }
  };
  return {
    name: "trim-manager-public-assets",
    apply: "build",
    closeBundle() {
      fs.rmSync(path.join(distDir, "samples"), { recursive: true, force: true });
      walkAndRemove(
        path.join(distDir, "champions"),
        rel =>
          /^champions\/[^/]+\/card\/master-1024\.png$/.test(rel) ||
          /^champions\/[^/]+\/vfx\/.+-inplay-2x\.gif$/.test(rel),
      );
    },
  };
}

/** Write dist/sw.js: the service worker with the list of built files it stores for offline play. */
function offlineWorker(): Plugin {
  const distDir = path.resolve(__dirname, "dist");
  return {
    name: "offline-worker",
    apply: "build",
    closeBundle() {
      const core = ["/", ...fs.readdirSync(path.join(distDir, "assets")).map(f => `/assets/${f}`)];
      const src = fs.readFileSync(path.resolve(__dirname, "sw.js"), "utf8");
      fs.writeFileSync(path.join(distDir, "sw.js"), src.replace("self.__CORE__", JSON.stringify(core)));
      // Without a 404 page Cloudflare Pages answers missing files with index.html and status 200, which sw.js would store as game code.
      fs.writeFileSync(path.join(distDir, "404.html"), '<!doctype html><title>Not found</title><p>Page not found. <a href="/">Open Lanebound</a></p>');
    },
  };
}

// Lanebreak Manager: plain-JS UI plus the Watch match view (React) on the Lanebound sim.
// Watch's public dir supplies the arena art, champion portraits and HUD fonts.
export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, "../watch/public"),
  plugins: [react(), tailwindcss(), trimManagerPublicAssets(), offlineWorker()],
  resolve: {
    alias: {
      "@sim": path.resolve(__dirname, "../../sim"),
      "@data": path.resolve(__dirname, "../../data"),
      "@watch": path.resolve(__dirname, "../watch/src"),
    },
  },
  worker: { format: "es" },
  server: { port: 5174, host: "127.0.0.1" },
  preview: { port: 4174, host: "127.0.0.1" },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
});
