#!/usr/bin/env node
/**
 * S5 tuning: run a grid of powerRatioV2 weight configs on the same Manager games
 * and report fight-winner Brier / AUC / logloss (v1 is the reference in every run).
 *   npx tsx apps/lab/fight-eval-tune.ts [--n 30] [--gap 0]
 */
import { simulate } from "../../sim/index.js";
import type { FightEvalV2Weights } from "../../sim/types.js";
import { matchConfig } from "../manager/js/engine.js";
// @ts-ignore untyped test helper
import { game } from "../manager/test/fit.mjs";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : d;
};
const N = Number(arg("--n", "30"));
const gap = Number(arg("--gap", "0"));

const CONFIGS: Array<{ name: string; w: FightEvalV2Weights }> = [
  { name: "v2_default", w: {} },
  { name: "v2_linear", w: { squareMix: 0 } },
  { name: "v2_mix50", w: { squareMix: 0.5 } },
  { name: "v2_no_cc", w: { cc: 0 } },
  { name: "v2_cc05", w: { cc: 0.05 } },
  { name: "v2_no_sustain", w: { sustain: 0 } },
  { name: "v2_sustain25", w: { sustain: 0.25 } },
  { name: "v2_skill50", w: { skill: 0.5 } },
  { name: "v2_skill150", w: { skill: 1.5 } },
  { name: "v2_linear_nosustain", w: { squareMix: 0, sustain: 0 } },
  { name: "v2_linear_cc05", w: { squareMix: 0, cc: 0.05 } },
  { name: "v2_mix50_nosustain_skill50", w: { squareMix: 0.5, sustain: 0, skill: 0.5 } },
  { name: "v2_linear_skill50", w: { squareMix: 0, skill: 0.5 } },
  { name: "v2_linear_skill75", w: { squareMix: 0, skill: 0.75 } },
  { name: "v2_linear_skill120", w: { squareMix: 0, skill: 1.2 } },
  { name: "v2_linear_cc05_skill50", w: { squareMix: 0, cc: 0.05, skill: 0.5 } },
  { name: "v2_linear_sustain25_skill50", w: { squareMix: 0, sustain: 0.25, skill: 0.5 } },
  { name: "v2_linear_nocc_skill50", w: { squareMix: 0, cc: 0, skill: 0.5 } },
];

interface Row { p1: number; p2: number; y: number }
function brier(rows: Row[], k: "p1" | "p2") {
  return rows.reduce((s, r) => s + (r[k] - r.y) ** 2, 0) / Math.max(1, rows.length);
}
function auc(rows: Row[], k: "p1" | "p2") {
  let win = 0, pair = 0;
  for (const a of rows) for (const b of rows) {
    if (a.y === b.y) continue;
    pair++;
    const hi = a.y === 1 ? a[k] : b[k];
    const lo = a.y === 1 ? b[k] : a[k];
    if (hi > lo) win++;
    else if (hi === lo) win += 0.5;
  }
  return pair ? win / pair : 0.5;
}
function logloss(rows: Row[], k: "p1" | "p2") {
  return -rows.reduce((s, r) => {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, r[k]));
    return s + (r.y === 1 ? Math.log(p) : Math.log(1 - p));
  }, 0) / Math.max(1, rows.length);
}

function evaluate(w: FightEvalV2Weights): { v1: Record<string, number>; v2: Record<string, number>; fights: number } {
  const rows: Row[] = [];
  for (let i = 0; i < N; i++) {
    const seed = 7000 + i;
    // @ts-ignore untyped helper
    const [a, b] = game(gap, 5000 + i) as [any, any];
    const cfg = matchConfig(a, b, seed);
    const withW = { ...cfg, teamfight: { ...cfg.teamfight, fight_eval_v2_weights: w } };
    const r = simulate({ ...withW, ai_trace: true });
    const trace = (r.ai_trace ?? []) as Array<Record<string, any>>;
    const calls = trace.filter((e) => e.type === "ai_l1" && e.team === "blue").sort((x, y) => x.t - y.t);
    const byFight = new Map<string, { t: number; p1: number; p2: number }>();
    for (const c of calls) {
      const fid = String(c.fight_id ?? "");
      if (!fid || byFight.has(fid)) continue;
      byFight.set(fid, { t: c.t, p1: Number(c.a_true), p2: Number(c.a_true_v2) });
    }
    const fights = [...byFight.values()].sort((x, y) => x.t - y.t);
    const deaths = r.events.filter((e) => e.type === "death") as Array<Record<string, any>>;
    for (let k = 0; k < fights.length; k++) {
      const start = fights[k]!.t;
      const end = k + 1 < fights.length ? fights[k + 1]!.t : Infinity;
      let bk = 0, rk = 0;
      for (const d of deaths) {
        const dt = d.t as number;
        if (dt < start || dt >= end) continue;
        if (String(d.unit_id).startsWith("blue:")) rk++;
        else if (String(d.unit_id).startsWith("red:")) bk++;
      }
      if (bk === rk) continue;
      rows.push({ p1: fights[k]!.p1, p2: fights[k]!.p2, y: bk > rk ? 1 : 0 });
    }
  }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    fights: rows.length,
    v1: { brier: round(brier(rows, "p1")), auc: round(auc(rows, "p1")), logloss: round(logloss(rows, "p1")) },
    v2: { brier: round(brier(rows, "p2")), auc: round(auc(rows, "p2")), logloss: round(logloss(rows, "p2")) },
  };
}

const out: any[] = [];
for (const c of CONFIGS) {
  const res = evaluate(c.w);
  out.push({ name: c.name, weights: c.w, fights: res.fights, v1: res.v1, v2: res.v2 });
  console.log(JSON.stringify(out[out.length - 1]));
}
