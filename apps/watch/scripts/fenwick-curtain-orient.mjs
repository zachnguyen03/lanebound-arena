/**
 * Shoot Fenwick Reed Curtain at three aim orientations (E–W, N–S, diagonal).
 * Gallery registers dual solos then three dedicated blue fenwick:R matches.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.argv[2] ?? "http://127.0.0.1:4173/watch/";
const outDir = process.argv[3] ?? "/opt/cursor/artifacts/wave2-watch";
fs.mkdirSync(outDir, { recursive: true });

const LABELS = ["ew", "ns", "diag"];

const browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() =>
  chromium.launch({ headless: true }),
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

async function waitGallery() {
  await page.getByTestId("vfx-zoom").waitFor({ timeout: 90_000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="vfx-skill"] option').length > 5,
    null,
    { timeout: 90_000 },
  );
}

async function setScrub(v) {
  await page.getByTestId("vfx-scrub").evaluate((el, x) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(x));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, v);
}

await page.goto(`${base}?vfx=fenwick:R`);
await waitGallery();
await page.getByTestId("vfx-skill").selectOption("fenwick:R");
await page.locator('label:has-text("hitbox") input').uncheck().catch(() => {});
await page.waitForTimeout(200);

const firstHint = (await page.getByTestId("vfx-cast").textContent()) ?? "";
const totalMatch = firstHint.match(/\/(\d+)/);
const total = totalMatch ? Number(totalMatch[1]) : 0;
console.log("total casts", total, firstHint.trim());

const blueIdx = [];
for (let i = 0; i < total; i++) {
  const hint = (await page.getByTestId("vfx-cast").textContent()) ?? "";
  if (/blue/i.test(hint)) blueIdx.push(i);
  if (i < total - 1) {
    await page.getByRole("button", { name: "▶" }).click().catch(() => {});
    await page.waitForTimeout(80);
  }
}
console.log("blue cast indices (one cycle)", blueIdx);

// Orient proofs are the last three blue casts (after dual blue solo).
const pick = blueIdx.length >= 3 ? blueIdx.slice(-3) : blueIdx;
if (pick.length < 3) {
  console.error("need ≥3 blue fenwick:R casts, got", blueIdx);
  await browser.close();
  process.exit(1);
}

// Reset to cast 0 via reload.
await page.goto(`${base}?vfx=fenwick:R`);
await waitGallery();
await page.getByTestId("vfx-skill").selectOption("fenwick:R");
await page.locator('label:has-text("hitbox") input').uncheck().catch(() => {});
await page.waitForTimeout(200);

let cur = 0;
for (let p = 0; p < pick.length; p++) {
  const target = pick[p];
  while (cur < target) {
    await page.getByRole("button", { name: "▶" }).click().catch(() => {});
    await page.waitForTimeout(80);
    cur++;
  }
  const hit = Number(await page.getByTestId("vfx-zoom").getAttribute("data-hit-rel"));
  await setScrub(hit + 0.25);
  await page.waitForTimeout(180);
  const cast = (await page.getByTestId("vfx-cast").textContent()) ?? "";
  const file = `fenwick-reed-curtain-${LABELS[p]}.png`;
  await page.getByTestId("vfx-zoom").screenshot({ path: path.join(outDir, file) });
  // Also refresh qa-after for lane-axis (ew) as the main after frame.
  if (LABELS[p] === "ew") {
    await page.getByTestId("vfx-zoom").screenshot({
      path: path.join(outDir, "qa-after/fenwick-reed-curtain-after.png"),
    });
    await page.getByTestId("vfx-zoom").screenshot({
      path: path.join(outDir, "fenwick-reed-curtain-gallery-zoom.png"),
    });
  }
  console.log("ok", file, cast.trim(), "hitRel", hit);
}

await browser.close();
console.log("done →", outDir);
