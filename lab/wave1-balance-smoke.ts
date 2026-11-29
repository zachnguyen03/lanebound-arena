/**
 * Short balance smoke: even-OVR Hold matches with each Wave-1 champ forced into
 * their slot on blue; report win rates. Spec numbers are not retuned here.
 */
import { defaultEvenConfig, simulate } from "../sim/index.js";
import type { MatchConfig } from "../sim/types.js";

const WAVE1: Array<{ id: string; slot: 0 | 1 | 2 | 3 | 4 }> = [
  { id: "vashti", slot: 0 },
  { id: "ivo", slot: 0 },
  { id: "mott", slot: 1 },
  { id: "pell", slot: 3 },
  { id: "hobb", slot: 4 },
  { id: "wenna", slot: 4 },
];

const N = 40;
const BASE_SEED = 20270110;

function withPick(seed: number, champ: string, slot: number): MatchConfig {
  const cfg = defaultEvenConfig(seed);
  const picks = cfg.blue.picks.slice();
  picks[slot] = champ;
  return {
    ...cfg,
    blue: { ...cfg.blue, picks },
    ai_enabled: true,
    forced_clock_end: false,
    constants: { MATCH_T: 180 },
  };
}

const rows: Array<{ champ: string; n: number; wins: number; losses: number; draws: number; wr: number }> = [];

for (const { id, slot } of WAVE1) {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (let i = 0; i < N; i++) {
    const r = simulate(withPick(BASE_SEED + i * 17 + id.charCodeAt(0), id, slot));
    const end = r.events.find((e) => e.type === "match_end");
    const winner = end?.winner;
    if (winner === "blue") wins++;
    else if (winner === "red") losses++;
    else draws++;
  }
  const wr = wins / N;
  rows.push({ champ: id, n: N, wins, losses, draws, wr });
  console.log(`${id}: ${wins}W/${losses}L/${draws}D wr=${(wr * 100).toFixed(1)}% (n=${N})`);
}

const mean = rows.reduce((s, r) => s + r.wr, 0) / rows.length;
console.log(`mean_wr=${(mean * 100).toFixed(1)}%`);
for (const r of rows) {
  const delta = r.wr - mean;
  if (Math.abs(delta) >= 0.2) {
    console.log(`OUTLIER ${r.champ}: wr=${(r.wr * 100).toFixed(1)}% delta=${(delta * 100).toFixed(1)}pp vs mean`);
  }
}
