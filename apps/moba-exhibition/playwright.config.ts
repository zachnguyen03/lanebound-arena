import { defineConfig } from "@playwright/test";

const URL = "http://127.0.0.1:4187";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 4,
  use: { baseURL: URL, viewport: { width: 1440, height: 900 } },
  // Against the built app: what ships, and no file watchers.
  webServer: {
    command: "npx vite build && npx vite preview --host 127.0.0.1 --port 4187 --strictPort",
    url: URL,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
