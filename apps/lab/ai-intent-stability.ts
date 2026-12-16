#!/usr/bin/env node
/**
 * S1 stability lab: intent changes per unit-minute and A→B→A flip pairs within 1 s
 * on Manager configs, with and without `teamfight.behavior_commitment`.
 *   npx tsx apps/lab/ai-intent-stability.ts [--n 100] [--gap 0]
 */
import { simulate } from "../../sim/index.js";
import { matchConfig } from "../manager/js/engine.js";
// @ts-ignore untyped test helper
import { game } from "../manager/test/fit.mjs";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : d;
};
const N = Number(arg("--n", "100"));
const gap = Number(arg("--gap", "0"));

function run(flag: boolean) {
  let changes = 0;
  let unitMinutes = 0;
  let flipPairs = 0;
  let matches = 0;
  for (let i = 0; i < N; i++) {
    const seed = 7000 + i;
    // @ts-ignore untyped helper
    const [a, b] = game(gap, 5000 + i) as [any, any];
    const cfg = matchConfig(a, b, seed);
    const c = { ...cfg, teamfight: { ...cfg.teamfight, behavior_commitment: flag } };
    const r = simulate(c);
    matches += 1;
    unitMinutes += (r.state.t / 60) * 10;
    const byUnit = new Map<string, Array<{ t: number; intent: string }>>();
    for (const e of r.events as Array<Record<string, any>>) {
      if (e.type !== "intent") continue;
      const id = String(e.unit_id);
      const arr = byUnit.get(id) ?? [];
      arr.push({ t: Number(e.t), intent: String(e.intent) });
      byUnit.set(id, arr);
    }
    for (const arr of byUnit.values()) {
      changes += Math.max(0, arr.length - 1);
      for (let k = 0; k + 2 < arr.length; k++) {
        const [a0, b0, c0] = [arr[k]!, arr[k + 1]!, arr[k + 2]!];
        if (a0.intent === c0.intent && a0.intent !== b0.intent && c0.t - a0.t <= 1.0 + 1e-9) {
          flipPairs += 1;
        }
      }
    }
  }
  return {
    n: N,
    matches,
    intent_changes_per_unit_min: +(changes / Math.max(1e-9, unitMinutes)).toFixed(3),
    flip_pairs_within_1s_per_match: +(flipPairs / Math.max(1, matches)).toFixed(2),
    changes,
    flipPairs,
  };
}

const off = run(false);
const on = run(true);
console.log(JSON.stringify({ off, on, delta: { changes_per_unit_min: +(on.intent_changes_per_unit_min - off.intent_changes_per_unit_min).toFixed(3), flips_per_match: +(on.flip_pairs_within_1s_per_match - off.flip_pairs_within_1s_per_match).toFixed(2) } }, null, 2));
