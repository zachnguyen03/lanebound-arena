/**
 * Wave-2 balance smoke: ≥200 seeded even-OVR sims that include wave-2 champs.
 * Reports win rate + pick count per wave-2 id, and bind-chain hold durations.
 */
import { evenOvrConfig } from "../../sim/match_config.js";
import { simulate } from "../../sim/index.js";
import { KITS } from "../../data/champions/kits.js";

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
] as const;

const POOL = [
  ...WAVE2,
  "brannoch",
  "sedge",
  "kerrig",
  "huntress",
  "ysol",
  "rhedan",
  "tolle",
  "helvar",
  "maelis",
  "saelo",
  "torun",
  "vashti",
  "ivo",
  "mott",
  "pell",
  "hobb",
  "wenna",
];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickLineup(rng: () => number, n = 5): string[] {
  const pool = POOL.slice();
  const out: string[] = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(rng() * pool.length);
    out.push(pool.splice(i, 1)[0]!);
  }
  // Guarantee at least one wave-2 on each side across the batch by forcing
  // when missing — still random which ones.
  if (!out.some((c) => (WAVE2 as readonly string[]).includes(c))) {
    out[Math.floor(rng() * out.length)] = WAVE2[Math.floor(rng() * WAVE2.length)]!;
  }
  return out;
}

const N = 220;
const picks: Record<string, number> = Object.fromEntries(WAVE2.map((c) => [c, 0]));
const wins: Record<string, number> = Object.fromEntries(WAVE2.map((c) => [c, 0]));
const games: Record<string, number> = Object.fromEntries(WAVE2.map((c) => [c, 0]));
const bindHolds: number[] = [];
let withWave2 = 0;

for (let i = 0; i < N; i++) {
  const seed = 20300000 + i;
  const rng = mulberry(seed);
  const blue = pickLineup(rng);
  const red = pickLineup(rng);
  const cfg = evenOvrConfig(seed);
  cfg.blue = { ...cfg.blue, picks: blue };
  cfg.red = { ...cfg.red, picks: red };
  const r = simulate(cfg);
  withWave2 += 1;
  const winner = r.state.winner; // "blue" | "red" | "draw"
  for (const [side, lineup] of [
    ["blue", blue],
    ["red", red],
  ] as const) {
    for (const c of lineup) {
      if (!(WAVE2 as readonly string[]).includes(c)) continue;
      picks[c]! += 1;
      games[c]! += 1;
      if (winner === side) wins[c]! += 1;
    }
  }
  // Bind-chain hold durations: Corvan pair leash / Tavi cage / Hobb-related leashes
  for (const u of r.state.units) {
    for (const e of u.status.effects) {
      if (e.kind !== "leash") continue;
      const src = r.state.units.find((x) => x.id === e.source_id);
      const champ = src?.champ ?? "";
      if (champ === "corvan" || champ === "tavi" || champ === "hobb") {
        // raw authored duration if present, else remaining at end is not useful —
        // read from events status_apply
      }
    }
  }
  for (const e of r.events) {
    if (e.type !== "status_apply") continue;
    if (e.kind !== "leash" && e.kind !== "root") continue;
    const src = r.state.units.find((x) => x.id === e.source_id);
    const champ = src?.champ ?? "";
    if (champ === "corvan" || champ === "tavi" || champ === "hobb") {
      const dur = Number(e.duration ?? e.raw_duration ?? e.remaining ?? NaN);
      if (Number.isFinite(dur)) bindHolds.push(dur);
    }
  }
}

console.log(JSON.stringify({ n: N, withWave2 }, null, 0));
console.log("champ\tpicks\twins\twin_rate");
const flagged: string[] = [];
for (const c of WAVE2) {
  const g = games[c] || 1;
  const wr = (wins[c]! / g) * 100;
  console.log(`${c}\t${picks[c]}\t${wins[c]}\t${wr.toFixed(1)}%`);
  if (wr < 40 || wr > 60) flagged.push(`${c} ${wr.toFixed(1)}%`);
}
console.log("bind_holds_n", bindHolds.length);
if (bindHolds.length) {
  const avg = bindHolds.reduce((a, b) => a + b, 0) / bindHolds.length;
  console.log(
    "bind_holds_s",
    { min: Math.min(...bindHolds), max: Math.max(...bindHolds), avg: Number(avg.toFixed(3)), n: bindHolds.length },
  );
}
console.log("flagged_outside_40_60", flagged);
void KITS;
