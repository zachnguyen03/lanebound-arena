/**
 * Focused re-shoot after kitMin air-layer + fenwick/tarq fixes.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.argv[2] ?? "http://127.0.0.1:4173/watch/";
const outDir = process.argv[3] ?? "/opt/cursor/artifacts/wave2-watch";
fs.mkdirSync(path.join(outDir, "qa-after"), { recursive: true });

const TARGETS = [
  // [champ, skill, team, extraOutNames[]]
  ["fenwick", "R", "blue", ["fenwick-reed-curtain-gallery-zoom.png", "qa-after/fenwick-reed-curtain-after.png"]],
  ["fenwick", "R", "red", []],
  ["fenwick", "Q", "blue", []],
  ["fenwick", "W", "blue", ["fenwick-reed-ring-gallery-zoom.png"]],
  ["tarq", "R", "blue", ["qa-after/tarq-R-blue-after.png"]],
  ["tarq", "R", "red", []],
  ["tarq", "Q", "blue", []],
  ["tarq", "W", "blue", []],
  ["tavi", "R", "red", ["tavi-field-gallery-zoom.png"]],
  ["tavi", "W", "red", []],
  ["ves", "W", "blue", []],
  ["ves", "W", "red", []],
  ["ves", "R", "blue", []],
  ["corvan", "W", "red", []],
  ["corvan", "Q", "red", []],
  ["ostra", "Q", "red", []],
  ["ostra", "W", "red", []],
  ["ostra", "R", "red", []],
  ["quill", "Q", "red", []],
  ["quill", "W", "red", []],
  ["quill", "R", "red", []],
];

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

const ok = [];
const missing = [];

for (const [champ, skill, wantTeam, extras] of TARGETS) {
  const sel = `${champ}:${skill}`;
  try {
    await page.goto(`${base}?vfx=${sel}`);
    await waitGallery();
    await page.getByTestId("vfx-skill").selectOption(sel).catch(() => {});
    await page.locator('label:has-text("hitbox") input').uncheck().catch(() => {});
    await page.waitForTimeout(120);
    for (let i = 0; i < 8; i++) {
      const hint = (await page.getByTestId("vfx-cast").textContent()) ?? "";
      if (hint.includes("0/0")) break;
      if (new RegExp(wantTeam, "i").test(hint)) break;
      await page.getByRole("button", { name: "▶" }).click().catch(() => {});
      await page.waitForTimeout(80);
    }
    const cast = (await page.getByTestId("vfx-cast").textContent()) ?? "";
    if (cast.includes("0/0") || !new RegExp(wantTeam, "i").test(cast)) {
      missing.push(`${sel}:${wantTeam}`);
      console.log("MISSING", sel, wantTeam, cast.trim());
      continue;
    }
    const hit = Number(await page.getByTestId("vfx-zoom").getAttribute("data-hit-rel"));
    // For fenwick R, scrub a bit past hit so run-phase sage line is up
    const scrub = champ === "fenwick" && skill === "R" ? hit + 0.15 : hit;
    await setScrub(scrub);
    await page.waitForTimeout(140);
    const file = `${champ}-${skill}-${wantTeam}-firing.png`;
    await page.getByTestId("vfx-zoom").screenshot({ path: path.join(outDir, file) });
    await page.screenshot({
      path: path.join(outDir, `${champ}-${skill}-${wantTeam}-gallery-1280.png`),
      fullPage: false,
    });
    for (const extra of extras) {
      await page.getByTestId("vfx-zoom").screenshot({ path: path.join(outDir, extra) });
    }
    console.log("ok", file, "scrub", scrub, cast.trim());
    ok.push(file);
  } catch (e) {
    missing.push(`${sel}:${wantTeam}`);
    console.log("ERR", sel, wantTeam, e.message);
  }
}

console.log(JSON.stringify({ ok: ok.length, missing }, null, 2));
await browser.close();
process.exit(missing.length ? 1 : 0);
