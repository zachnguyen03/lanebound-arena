#!/usr/bin/env node
/**
 * Generic paired A/B for opt-in teamfight flags on Manager configs.
 *   npx tsx apps/lab/opt-in-ab.ts --flag ai_imperfection --n 100
 *   npx tsx apps/lab/opt-in-ab.ts --flag ult_fallback --n 40
 */
import { simulate, emptyFeelSummary, addFeelTrace, feelRates } from "../../sim/index.js";
import { matchConfig } from "../manager/js/engine.js";
// @ts-ignore untyped test helper
import { game } from "../manager/test/fit.mjs";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : d;
};
const flag = arg("--flag", "ult_fallback") as
  | "ai_imperfection"
  | "ult_fallback"
  | "behavior_commitment"
  | "attr_decisions";
const N = Number(arg("--n", "40"));
const gap = Number(arg("--gap", "0"));

function run(on: boolean) {
  let wins = 0;
  let dur = 0;
  let deaths = 0;
  const feel = emptyFeelSummary();
  for (let i = 0; i < N; i++) {
    const seed = 7000 + i;
    // @ts-ignore untyped helper
    const [a, b] = game(gap, 5000 + i) as [any, any];
    const cfg = matchConfig(a, b, seed);
    const tf = { ...cfg.teamfight, ...(on ? { [flag]: true } : {}) };
    const r = simulate({ ...cfg, teamfight: tf, ai_trace: true });
    if (r.state.winner === "blue") wins++;
    dur += r.state.t;
    deaths += r.events.filter((e) => e.type === "death").length;
    addFeelTrace(feel, r.ai_trace ?? [], 0.1);
  }
  const rates = feelRates(feel);
  return {
    n: N,
    flag,
    on,
    blue_win_pct: Math.round((100 * wins) / N * 10) / 10,
    duration_s: Math.round((dur / N) * 10) / 10,
    deaths: Math.round((deaths / N) * 10) / 10,
    ult_casts_per_game: rates.ult_casts_per_game,
    ult_opportunity_cast_pct: rates.ult_opportunity_cast_pct,
    ult_opportunities_held_per_game: rates.ult_opportunities_held_per_game,
    cast_move_mismatch_pct: rates.cast_move_mismatch_pct,
  };
}

console.log(JSON.stringify(run(false)));
console.log(JSON.stringify(run(true)));
