/**
 * Wave-2 special VFX frames from scripted Watch imports (1280 wide).
 * Usage: node apps/watch/scripts/wave2-special-shots.mjs [baseUrl] [outDir]
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.argv[2] ?? "http://127.0.0.1:4173/watch/";
const outDir = process.argv[3] ?? "/opt/cursor/artifacts/wave2-watch";
fs.mkdirSync(outDir, { recursive: true });
const cfgDir = path.join(outDir, "special-configs");
fs.mkdirSync(cfgDir, { recursive: true });

const ATTRS = {
  aim: 70,
  reflexes: 70,
  execution: 70,
  decision: 70,
  positioning: 70,
  teamwork: 70,
};

function side(picks) {
  return {
    picks,
    players: [0, 1, 2, 3, 4].map((i) => ({
      name: `P${i}`,
      attrs: { ...ATTRS },
      mastery: {},
    })),
    tactics: { preset: "hold_the_pit", aggression: 0, protect_the_carry: true, combo_style: "auto" },
  };
}

function cfg(partial) {
  return {
    seed: 20310001,
    draft_mode: "fixed",
    forced_clock_end: true,
    ai_enabled: false,
    notes: "wave2-special",
    blue: side(["ostra", "corvan", "quill", "teodric", "fenwick"]),
    red: side(["garrow", "tarq", "yarrow", "tavi", "ves"]),
    constants: { MATCH_T: 8.0 },
    ...partial,
  };
}

const SPECS = [
  {
    file: "tavi-field-blue-firing.png",
    label: "tavi-field",
    config: cfg({
      unit_overrides: {
        "red:adc": { x: 14, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
        "blue:adc": { x: 11, y: 8, level: 7, champ: "teodric", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      scripted_casts: [
        { tick: 2, source_id: "red:adc", skill: "W", aim_x: 11, aim_y: 8, force_hit: true },
        { tick: 20, source_id: "red:adc", skill: "R", aim_x: 12, aim_y: 8, force_hit: true },
      ],
    }),
    seekTicks: [8, 25],
  },
  {
    file: "ves-eye-of-the-gale-red-firing.png",
    label: "ves-eye-of-the-gale",
    config: cfg({
      unit_overrides: {
        "red:support": { x: 16, y: 8, level: 7, champ: "ves", spawn_shield_until: 0, auto_next_start_t: 999 },
        "blue:mid": { x: 12, y: 8, level: 7, champ: "quill", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      scripted_casts: [{ tick: 2, source_id: "red:support", skill: "R", aim_x: 12, aim_y: 8, force_hit: true }],
    }),
    seekTicks: [12, 20, 30],
  },
  {
    file: "fenwick-reed-ring-blue-firing.png",
    label: "fenwick-reed-ring",
    config: cfg({
      unit_overrides: {
        "blue:support": { x: 10, y: 8, level: 7, champ: "fenwick", spawn_shield_until: 0, auto_next_start_t: 999 },
        "blue:adc": { x: 11, y: 8, level: 7, champ: "teodric", spawn_shield_until: 0, auto_next_start_t: 999 },
        "red:adc": { x: 16, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      scripted_casts: [{ tick: 2, source_id: "blue:support", skill: "W", target_id: "blue:adc", force_hit: true }],
    }),
    seekTicks: [6, 10],
  },
  {
    file: "fenwick-reed-curtain-reed-burst-blue-firing.png",
    label: "fenwick-reed-curtain-reed-burst",
    config: cfg({
      unit_overrides: {
        "blue:support": { x: 12, y: 8, level: 7, champ: "fenwick", spawn_shield_until: 0, auto_next_start_t: 999 },
        // Ranged ADC east of curtain; ally west — auto path crosses the wall.
        "red:adc": {
          x: 18,
          y: 8,
          level: 7,
          champ: "huntress",
          spawn_shield_until: 0,
          auto_next_start_t: 0.05,
          hp: 9000,
        },
        "blue:adc": { x: 8, y: 8, level: 7, champ: "teodric", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      // Curtain across the lane; Huntress autos then cross it → reed-burst.
      scripted_casts: [
        { tick: 2, source_id: "blue:support", skill: "R", aim_x: 14, aim_y: 8, force_hit: true },
      ],
    }),
    seekTicks: [10, 20, 24],
  },
  {
    file: "corvan-chain-blue-firing.png",
    label: "corvan-chain",
    config: cfg({
      unit_overrides: {
        "blue:jungle": { x: 10, y: 8, level: 7, champ: "corvan", spawn_shield_until: 0, auto_next_start_t: 999 },
        "red:adc": { x: 13, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        "red:top": { x: 14, y: 8, level: 7, champ: "garrow", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      scripted_casts: [{ tick: 2, source_id: "blue:jungle", skill: "R", target_id: "red:adc", force_hit: true }],
    }),
    seekTicks: [8, 12, 16],
  },
  {
    file: "quill-phased-blue-firing.png",
    label: "quill-phased",
    config: cfg({
      unit_overrides: {
        "blue:mid": { x: 12, y: 8, level: 7, champ: "quill", spawn_shield_until: 0, auto_next_start_t: 999 },
        "red:adc": { x: 12.5, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      scripted_casts: [{ tick: 2, source_id: "blue:mid", skill: "R", force_hit: true }],
    }),
    seekTicks: [8, 12, 16],
  },
  {
    file: "teodric-rust-air-s1-blue-firing.png",
    label: "teodric-rust-air-s1",
    config: cfg({
      unit_overrides: {
        "blue:adc": { x: 12, y: 8, level: 7, champ: "teodric", spawn_shield_until: 0, auto_next_start_t: 0.2 },
        "red:adc": { x: 12.8, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      },
      scripted_casts: [],
    }),
    seekTicks: [6, 12, 18, 24],
    multi: [
      { tick: 8, file: "teodric-rust-air-s1-blue-firing.png" },
      { tick: 16, file: "teodric-rust-air-s2-blue-firing.png" },
      { tick: 24, file: "teodric-rust-air-blue-firing.png" },
    ],
  },
];

const browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() =>
  chromium.launch({ headless: true }),
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

async function seekTick(t) {
  await page.getByTestId("scrubber").evaluate((el, x) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(x));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, t);
  await page.waitForTimeout(120);
}

const saved = [];
for (const spec of SPECS) {
  const cfgPath = path.join(cfgDir, `${spec.label}.json`);
  fs.writeFileSync(cfgPath, JSON.stringify(spec.config, null, 2));
  await page.goto(base);
  const input = page.getByTestId("config-file");
  try {
    await input.waitFor({ state: "attached", timeout: 90_000 });
  } catch {
    console.log("no config-file; skip", spec.label);
    continue;
  }
  await input.setInputFiles(cfgPath);
  await page.getByTestId("arena-canvas").waitFor({ timeout: 90_000 });
  await page.waitForTimeout(300);

  const shots = spec.multi ?? [{ tick: spec.seekTicks[Math.floor(spec.seekTicks.length / 2)] ?? 10, file: spec.file }];
  for (const s of shots) {
    await seekTick(s.tick);
    const dest = path.join(outDir, s.file);
    await page.screenshot({ path: dest, fullPage: false });
    saved.push(s.file);
    console.log("ok", s.file, "tick", s.tick);
  }
}

fs.writeFileSync(path.join(outDir, "special-manifest.json"), JSON.stringify({ saved }, null, 2));
console.log(`specials done ${saved.length} → ${outDir}`);
await browser.close();
process.exit(saved.length ? 0 : 1);
