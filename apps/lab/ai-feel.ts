#!/usr/bin/env node
/**
 * AI feel lab over the Q1 decision trace (Manager config: points + TEAMFIGHT_R3 + attr_scaling).
 *   npx tsx apps/lab/ai-feel.ts [--n 20] [--gap 0] [--json] [--out file.json]
 *
 * Reports per game:
 *  - idle exposure: unit-seconds in idle-like branches, and how much of that is
 *    with an enemy in attack range or during an active Fight Call;
 *  - focus gaps: fight-active unit-seconds with no team focus;
 *  - ult opportunity cost: R-ready fight unit-seconds by no-cast reason;
 *  - cast/move target disagreement rate and cast target source.
 */
import fs from "node:fs";
import {
  addFeelTrace,
  emptyFeelSummary,
  feelRates,
  IDLE_LIKE_BRANCHES,
  simulate,
} from "../../sim/index.js";
import type { AiTraceEvent } from "../../sim/index.js";
import { matchConfig } from "../manager/js/engine.js";
// @ts-ignore untyped test helper (career-scale lineups from the refit fitter)
import { game } from "../manager/test/fit.mjs";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : d;
};
const n = Number(arg("--n", "20"));
const gap = Number(arg("--gap", "0"));
const outPath = arg("--out", "");
const asJson = argv.includes("--json");

const acc = emptyFeelSummary();
const perGame: Array<Record<string, number>> = [];
for (let i = 0; i < n; i++) {
  const seed = 7000 + i;
  // @ts-ignore untyped helper
  const [a, b] = game(gap, 5000 + i) as [any, any];
  const cfg = matchConfig(a, b, seed);
  const withOpts = {
    ...cfg,
    teamfight: {
      ...cfg.teamfight,
      ...(argv.includes("--angle") ? { ult_angle_search: true } : {}),
      ...(argv.includes("--behavior") ? { behavior_commitment: true } : {}),
      ...(argv.includes("--fight-v2") ? { fight_eval_v2: true } : {}),
    },
  };
  const r = simulate({ ...withOpts, ai_trace: true });
  const trace = (r.ai_trace ?? []) as AiTraceEvent[];
  const before = { ...acc };
  addFeelTrace(acc, trace, 0.1);
  // per-game delta (for averages)
  const gameAcc = emptyFeelSummary();
  gameAcc.games = 1;
  // Re-run add on a fresh accumulator for this game only.
  const g = emptyFeelSummary();
  addFeelTrace(g, trace, 0.1);
  perGame.push(feelRates(g));
  void before;
}

const rates = feelRates(acc);
const result = {
  config: { n, gap },
  rates,
  branches: Object.fromEntries(
    Object.entries(acc.branches).sort((a, b) => b[1] - a[1]),
  ),
  cast_target_sources: acc.cast_target_sources,
  cast_reject_reasons: acc.cast_reject_reasons,
  ult_no_cast_reasons: acc.ult_no_cast_reasons,
  ult_opportunity_reasons: acc.ult_opportunity_reasons,
};
if (outPath) fs.writeFileSync(outPath, JSON.stringify({ ...result, per_game: perGame }, null, 2) + "\n");
if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`AI feel lab (Manager config, gap ${gap}, n=${n})`);
  for (const [k, v] of Object.entries(rates)) console.log(`  ${k}: ${v}`);
  console.log("idle-like branches (decisions):");
  for (const [b, c] of Object.entries(result.branches)) {
    if (IDLE_LIKE_BRANCHES.has(b)) console.log(`  ${b}: ${c}`);
  }
  console.log("ult no-cast reasons (unit-ticks):", result.ult_no_cast_reasons);
  console.log("cast target sources:", result.cast_target_sources);
  console.log("cast reject reasons:", result.cast_reject_reasons);
}
