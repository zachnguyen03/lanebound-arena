/**
 * Capture career draft with Wave-1 portraits/cards from the built career app (:5174).
 */
import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = "/opt/cursor/artifacts/wave1_career_draft.png";

const gen = spawnSync("npx", ["tsx", "lab/dump-career-session.ts"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 8 * 1024 * 1024,
});
if (gen.status !== 0) {
  console.error(gen.stderr || gen.stdout);
  process.exit(1);
}
if (gen.stderr) console.error(gen.stderr.trim());
const json = gen.stdout.trim();
if (!json.startsWith("{")) {
  console.error("bad session json", json.slice(0, 200));
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto("http://127.0.0.1:5174/");
await page.waitForTimeout(400);

await page.evaluate(async (text) => {
  await new Promise((resolve, reject) => {
    const req = indexedDB.open("lanebound-career", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("save")) req.result.createObjectStore("save");
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("save", "readwrite");
      tx.objectStore("save").put(text, "current");
      tx.oncomplete = () => resolve(null);
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}, json);

await page.reload();
await page.waitForTimeout(1000);

// Menu → Continue (resume save)
await page.getByRole("button", { name: /Continue/i }).first().click();
await page.waitForTimeout(500);

// Header Continue → MatchDeck (tactics)
await page.getByRole("button", { name: /Continue/i }).first().click();
await page.waitForTimeout(500);

// Draft subtab
await page.getByRole("button", { name: /^Draft$/i }).click();
await page.waitForTimeout(600);

const hasDraft = (await page.getByTestId("draft").count()) > 0;
await page.screenshot({ path: out, fullPage: false });
console.log("wrote", out, "draft?", hasDraft);
await browser.close();
if (!hasDraft) process.exit(2);
