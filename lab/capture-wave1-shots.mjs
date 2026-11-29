/**
 * Capture Wave-1 Watch screenshots at 1280 wide from the real built app.
 * Usage (after `npm run watch:build` + preview on :4173):
 *   node lab/capture-wave1-shots.mjs
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = "/opt/cursor/artifacts";
const sampleDir = path.join(root, "apps/watch/public/samples/wave1");
const index = JSON.parse(fs.readFileSync(path.join(sampleDir, "index.json"), "utf8"));

fs.mkdirSync(outDir, { recursive: true });

const CHAMPS = ["vashti", "ivo", "mott", "pell", "hobb", "wenna"];
const SKILLS = ["Q", "W", "R"];

async function loadJsonl(page, file) {
  const text = fs.readFileSync(path.join(sampleDir, file), "utf8");
  await page.goto("http://127.0.0.1:4173/");
  await page.getByTestId("file-input").setInputFiles({
    name: file,
    mimeType: "application/jsonl",
    buffer: Buffer.from(text),
  });
  await page.getByTestId("arena-canvas").waitFor({ state: "visible", timeout: 60_000 });
}

async function scrub(page, tick) {
  await page.getByTestId("scrubber").fill(String(tick));
  // Allow one paint after scrub.
  await page.waitForTimeout(80);
}

async function shot(page, name) {
  const dest = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: dest, fullPage: false });
  console.log("wrote", dest);
  return dest;
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

try {
  for (const champ of CHAMPS) {
    for (const team of ["blue", "red"]) {
      const key = `${champ}-${team}`;
      const entry = index[key];
      await loadJsonl(page, entry.file);
      for (const skill of SKILLS) {
        const tick = entry.casts[skill];
        // Scrub a few ticks into the cast so telegraph/VFX are visible.
        await scrub(page, tick + 2);
        await shot(page, `wave1_${champ}_${team}_${skill}`);
      }
    }
  }

  {
    const entry = index["ivo-twofaces"];
    await loadJsonl(page, entry.file);
    await scrub(page, entry.ticks.faces + 1);
    await shot(page, "wave1_ivo_twofaces_overlay");
  }

  {
    const entry = index["status-stack"];
    await loadJsonl(page, entry.file);
    await scrub(page, entry.ticks.stack);
    await shot(page, "wave1_status_stack_faces");
  }

  {
    const entry = index["hobb-decoy"];
    await loadJsonl(page, entry.file);
    await scrub(page, entry.ticks.decoy + 1);
    await shot(page, "wave1_hobb_decoy");
  }

  {
    const entry = index["wenna-root"];
    await loadJsonl(page, entry.file);
    // Root plate / coil strip on the status_apply tick.
    await scrub(page, entry.ticks.root ?? (entry.ticks.Q ?? 20) + 3);
    await shot(page, "wave1_wenna_root_plate");
  }

} finally {
  await browser.close();
}

console.log("done", outDir);
