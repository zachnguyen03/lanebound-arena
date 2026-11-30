/**
 * Wave-2 Done-means screenshots from the built Watch app (base /watch/).
 * Usage: node apps/watch/scripts/wave2-proof-shots.mjs [baseUrl] [outDir]
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.argv[2] ?? "http://127.0.0.1:4173/watch/";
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
const SKILLS = ["Q", "W", "R"];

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

const options = [];
await page.goto(`${base}?vfx=ostra:Q`);
await waitGallery();
const allOpts = await page.$$eval('[data-testid="vfx-skill"] option', (os) => os.map((o) => o.value));
console.log("gallery options with wave2:", allOpts.filter((o) => WAVE2.some((c) => o.startsWith(c + ":"))).length);

const missing = [];
const shot = [];

async function shootCast(champ, skill, wantTeam) {
  const sel = `${champ}:${skill}`;
  await page.goto(`${base}?vfx=${sel}`);
  await waitGallery();
  await page.getByTestId("vfx-skill").selectOption(sel).catch(() => {});
  await page.locator('label:has-text("hitbox") input').uncheck().catch(() => {});
  await page.waitForTimeout(150);
  // Advance cast index until the requested team (blue/red dual matches).
  for (let i = 0; i < 8; i++) {
    const hint = (await page.getByTestId("vfx-cast").textContent()) ?? "";
    if (hint.includes("0/0")) return null;
    if (new RegExp(wantTeam, "i").test(hint)) break;
    await page.getByRole("button", { name: "▶" }).click().catch(() => {});
    await page.waitForTimeout(80);
  }
  const cast = (await page.getByTestId("vfx-cast").textContent()) ?? "";
  if (cast.includes("0/0") || !new RegExp(wantTeam, "i").test(cast)) return null;
  const hit = Number(await page.getByTestId("vfx-zoom").getAttribute("data-hit-rel"));
  await setScrub(hit);
  await page.waitForTimeout(120);
  const file = `${champ}-${skill}-${wantTeam}-firing.png`;
  await page.getByTestId("vfx-zoom").screenshot({ path: path.join(outDir, file) });
  await page.screenshot({ path: path.join(outDir, `${champ}-${skill}-${wantTeam}-gallery-1280.png`), fullPage: false });
  console.log("ok", file, "hitRel", hit, cast.trim());
  return file;
}

// Primary: alternate coverage across the set (existing blue/red mix).
for (const champ of WAVE2) {
  for (const skill of SKILLS) {
    // Prefer the side already used in prior mix; shoot both when available.
    const teams =
      champ === "ostra" || champ === "quill" || champ === "tarq"
        ? ["blue", "red"]
        : [WAVE2.indexOf(champ) % 2 === 0 ? "blue" : "red"];
    for (const team of teams) {
      const file = await shootCast(champ, skill, team);
      if (!file) {
        missing.push(`${champ}:${skill}:${team}`);
        console.log("MISSING cast", champ, skill, team);
      } else shot.push(file);
    }
  }
}

// Special: open live match with all wave-2 and scrub to interesting ticks via import
const specialCfg = {
  seed: 20261201,
  draft_mode: "fixed",
  forced_clock_end: true,
  ai_enabled: true,
  notes: "Wave-2 proof specials",
  blue: {
    picks: ["ostra", "garrow", "quill", "fenwick", "tarq"],
    players: [0, 1, 2, 3, 4].map((i) => ({
      name: `B${i}`,
      attrs: { aim: 70, reflexes: 70, execution: 70, decision: 70, positioning: 70, teamwork: 70 },
      mastery: {},
    })),
    tactics: { preset: "hold_the_pit", aggression: 0, protect_the_carry: true, combo_style: "auto" },
  },
  red: {
    picks: ["corvan", "yarrow", "teodric", "tavi", "ves"],
    players: [0, 1, 2, 3, 4].map((i) => ({
      name: `R${i}`,
      attrs: { aim: 70, reflexes: 70, execution: 70, decision: 70, positioning: 70, teamwork: 70 },
      mastery: {},
    })),
    tactics: { preset: "hold_the_pit", aggression: 0, protect_the_carry: true, combo_style: "auto" },
  },
};
const cfgPath = path.join(outDir, "wave2-all-ten.json");
fs.writeFileSync(cfgPath, JSON.stringify(specialCfg));

await page.goto(base);
await page.getByTestId("config-file").waitFor({ timeout: 30_000 }).catch(() => null);
// MatchSetup uses a file input labelled Import JSON
const input = page.locator('input[type="file"]').first();
if (await input.count()) {
  await input.setInputFiles(cfgPath);
  await page.getByTestId("arena-canvas").waitFor({ timeout: 90_000 });
  // scrub via transport if available
  for (const tick of [40, 80, 120, 160, 200, 280]) {
    await page.evaluate((t) => {
      const eng = window.__watchEngine;
      if (eng && typeof eng.seek === "function") eng.seek(t);
      const scrub = document.querySelector('[data-testid="transport-scrub"]');
      if (scrub) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(scrub, String(t));
        scrub.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, tick);
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(outDir, `special-allten-tick${tick}-1280.png`),
      fullPage: false,
    });
  }
  console.log("special all-ten frames saved");
} else {
  console.log("no file input for import; skip live specials");
}

fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify({ shot, missing, optionsWave2: allOpts.filter((o) => WAVE2.some((c) => o.startsWith(c + ":"))) }, null, 2),
);
console.log(`done shots=${shot.length} missing=${missing.length} → ${outDir}`);
await browser.close();
process.exit(missing.length ? 1 : 0);
