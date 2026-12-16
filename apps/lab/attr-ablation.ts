#!/usr/bin/env node
/**
 * S3 attribute ablation: how much win-rate effect comes from attr_scaling vs
 * behaviour hooks (perception + Decision target-switch margin).
 *   npx tsx apps/lab/attr-ablation.ts [--n 20] [--gap 30]
 * Teams get all six sim attributes at 60 +/- gap/2 (A stronger).
 */
import { simulate } from "../../sim/index.js";
import { matchConfig, SIM_ATTRS } from "../manager/js/engine.js";
import { ATTR_SCALING } from "../../sim/combat.js";
// @ts-ignore untyped test helper
import { game } from "../manager/test/fit.mjs";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : d;
};
const N = Number(arg("--n", "20"));
const gap = Number(arg("--gap", "30"));
const hi = 60 + gap / 2;
const lo = 60 - gap / 2;

function withAttrs(team: any, value: number) {
  return {
    ...team,
    lineup: team.lineup.map((p: any) => {
      const q: any = { ...p };
      for (const k of SIM_ATTRS) q[k] = value;
      return q;
    }),
  };
}

const sweep = argv.includes("--sweep");
const scaled = (factor: number) =>
  Object.fromEntries(Object.entries(ATTR_SCALING).map(([k, v]) => [k, v * factor])) as any;
const CONFIGS: Array<{ name: string; attr_scaling: any; attr_decisions: boolean }> = sweep
  ? [1, 0.75, 0.5, 0.25, 0].map((s) => ({
      name: `scale_${s}`,
      attr_scaling: scaled(s),
      attr_decisions: true,
    }))
  : [
      { name: "scaling_on", attr_scaling: true, attr_decisions: false },
      { name: "scaling_off", attr_scaling: false, attr_decisions: false },
      { name: "scaling_on+attr_decisions", attr_scaling: true, attr_decisions: true },
      { name: "scaling_off+attr_decisions", attr_scaling: false, attr_decisions: true },
    ];

const out: any[] = [];
for (const c of CONFIGS) {
  let blueWins = 0;
  let duration = 0;
  let deaths = 0;
  for (let i = 0; i < N; i++) {
    const seed = 7000 + i;
    // @ts-ignore untyped helper
    const [a0, b0] = game(0, 5000 + i) as [any, any];
    const a = withAttrs(a0, hi);
    const b = withAttrs(b0, lo);
    const cfg = matchConfig(a, b, seed, { attr_scaling: c.attr_scaling as any });
    if (c.attr_decisions) {
      cfg.teamfight = { ...cfg.teamfight, attr_decisions: true };
    }
    const r = simulate(cfg);
    if (r.state.winner === "blue") blueWins += 1;
    duration += r.state.t;
    deaths += r.events.filter((e) => e.type === "death").length;
  }
  out.push({
    name: c.name,
    n: N,
    attr_gap: gap,
    attr_scaling: c.attr_scaling,
    attr_decisions: c.attr_decisions,
    blue_win_pct: Math.round((100 * blueWins) / N * 10) / 10,
    avg_duration_s: Math.round((duration / N) * 10) / 10,
    avg_deaths: Math.round((deaths / N) * 10) / 10,
  });
  console.log(JSON.stringify(out[out.length - 1]));
}
