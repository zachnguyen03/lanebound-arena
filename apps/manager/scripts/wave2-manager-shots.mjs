/**
 * Manager draft (all ten wave-2 portraits) + career pick/play proof at 1280.
 * Usage: node apps/manager/scripts/wave2-manager-shots.mjs [baseUrl] [outDir]
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.argv[2] ?? "http://127.0.0.1:4174/";
const outDir = process.argv[3] ?? "/opt/cursor/artifacts/wave2-watch";
fs.mkdirSync(outDir, { recursive: true });

const WAVE2 = [
  "ostra",
  "garrow",
  "tarq",
  "corvan",
  "quill",
  "yarrow",
  "teodric",
  "tavi",
  "ves",
  "fenwick",
];

const browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() =>
  chromium.launch({ headless: true }),
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", (e) => console.log("PAGEERR", e.message));

await page.goto(`${base}#/menu`);
await page.waitForTimeout(400);
await page.getByRole("link", { name: "New career" }).click();
await page.locator("a.region").first().click();
await page.locator("#start").click();
await expectVisible(page, "header.top");

// Advance to first playable fixture
for (let i = 0; i < 40; i++) {
  const cont = page.locator("#continue");
  const txt = (await cont.textContent().catch(() => "")) ?? "";
  if (!txt.includes("Continue")) break;
  await page.locator("#simmenu").click();
  await page.locator('[data-mode="match"]').click();
  await cont.waitFor({ state: "visible", timeout: 120_000 });
}
await page.locator("#continue").click();
await expectVisible(page, ".cards-select");
await page.locator("#lockcards").click();
await expectVisible(page, ".draft");

// Wait for pool portraits; scroll draft to show wave-2
await page.waitForTimeout(500);
const found = {};
for (const id of WAVE2) {
  const el = page.locator(`[data-champ="${id}"], [data-id="${id}"], img[alt*="${id}" i], .pool [title*="${id}" i], .champ[data-slug="${id}"]`);
  found[id] = (await el.count()) > 0;
}
// Broader: any img src containing wave2 slug
const srcHits = await page.evaluate((ids) => {
  const out = {};
  for (const id of ids) {
    out[id] = [...document.querySelectorAll("img")].some((img) => (img.src || "").toLowerCase().includes(id));
  }
  return out;
}, WAVE2);
console.log("portrait hits", { found, srcHits });

await page.screenshot({ path: path.join(outDir, "manager-draft-wave2-portraits-1280.png"), fullPage: false });

// Prefer picking a wave-2 champ if visible in pool
let picked = null;
for (const id of WAVE2) {
  const cell = page.locator(`.pool button, .pool .champ, .draft-pool button, [data-champ]`).filter({ hasText: new RegExp(id, "i") }).first();
  if (await cell.count()) {
    await cell.click().catch(() => {});
    picked = id;
    break;
  }
  const byImg = page.locator(`img[src*="${id}"]`).first();
  if (await byImg.count()) {
    await byImg.click({ force: true }).catch(() => {});
    picked = id;
    break;
  }
}
if (!picked) {
  // Click first available pool champ; later lock
  const any = page.locator(".pool button, .draft .pool button, .champ-btn").first();
  if (await any.count()) await any.click().catch(() => {});
}

while (!(await page.locator("#start").count())) {
  if (await page.locator("#lock").count()) await page.locator("#lock").click();
  else await page.waitForTimeout(200);
}
await page.screenshot({ path: path.join(outDir, "manager-draft-wave2-picked-1280.png"), fullPage: false });
await page.locator("#start").click();
await expectVisible(page, ".live canvas");
await page.locator('[data-speed="4"]').click().catch(() => {});
await page.waitForTimeout(3500);
await page.screenshot({ path: path.join(outDir, "manager-career-wave2-match-1280.png"), fullPage: false });

fs.writeFileSync(
  path.join(outDir, "manager-manifest.json"),
  JSON.stringify({ picked, found, srcHits, files: [
    "manager-draft-wave2-portraits-1280.png",
    "manager-draft-wave2-picked-1280.png",
    "manager-career-wave2-match-1280.png",
  ] }, null, 2),
);
console.log("manager shots done", { picked });
await browser.close();

async function expectVisible(page, sel) {
  await page.locator(sel).first().waitFor({ state: "visible", timeout: 60_000 });
}
