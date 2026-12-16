#!/usr/bin/env node
/**
 * S5 validation: compare fight evaluator v1 vs v2 as a fight-winner predictor.
 *   npx tsx apps/lab/fight-eval-lab.ts [--n 60] [--gap 0]
 * Ground truth: deaths in the window from a fight's first blue call to the next
 * fight's first call; blue wins the fight if it scored more kills (ties skipped).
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
const N = Number(arg("--n", "60"));
const gap = Number(arg("--gap", "0"));

interface Row { t: number; p1: number; p2: number; y: number }
const rows: Row[] = [];
for (let i = 0; i < N; i++) {
  const seed = 7000 + i;
  // @ts-ignore untyped helper
  const [a, b] = game(gap, 5000 + i) as [any, any];
  const cfg = matchConfig(a, b, seed);
  const r = simulate({ ...cfg, ai_trace: true });
  const trace = (r.ai_trace ?? []) as Array<Record<string, any>>;
  const calls = trace
    .filter((e) => e.type === "ai_l1" && e.team === "blue")
    .sort((x, y) => x.t - y.t);
  // Cleaner label: a fight window is [first blue call, last blue call + 0.6 s]
  // for that fight_id (no deaths from the downtime after a fight are included).
  const byFight = new Map<string, { t: number; last: number; p1: number; p2: number }>();
  for (const c of calls) {
    const fid = String(c.fight_id ?? "");
    if (!fid) continue;
    const t = Number(c.t);
    const cur = byFight.get(fid);
    if (!cur) byFight.set(fid, { t, last: t, p1: Number(c.a_true), p2: Number(c.a_true_v2) });
    else cur.last = Math.max(cur.last, t);
  }
  const fights = [...byFight.values()].sort((x, y) => x.t - y.t);
  const deaths = r.events.filter((e) => e.type === "death") as Array<Record<string, any>>;
  for (let k = 0; k < fights.length; k++) {
    const start = fights[k]!.t;
    const end = Math.min(fights[k]!.last + 0.6, k + 1 < fights.length ? fights[k + 1]!.t : Infinity);
    let bk = 0;
    let rk = 0;
    for (const d of deaths) {
      const dt = d.t as number;
      if (dt < start || dt >= end) continue;
      if (String(d.unit_id).startsWith("blue:")) rk += 1;
      else if (String(d.unit_id).startsWith("red:")) bk += 1;
    }
    if (bk === rk) continue;
    rows.push({ t: start, p1: fights[k]!.p1, p2: fights[k]!.p2, y: bk > rk ? 1 : 0 });
  }
}

function brier(rows: Row[], key: "p1" | "p2"): number {
  return rows.reduce((s, r) => s + (r[key] - r.y) ** 2, 0) / Math.max(1, rows.length);
}
function auc(rows: Row[], key: "p1" | "p2"): number {
  let win = 0;
  let pair = 0;
  for (const a of rows) for (const b of rows) {
    if (a.y === b.y) continue;
    pair += 1;
    if (a.y === 1 && a[key] > b[key]) win += 1;
    else if (a.y === 0 && a[key] < b[key]) win += 1;
    else if (a[key] === b[key]) win += 0.5;
  }
  return pair ? win / pair : 0.5;
}
function logLoss(rows: Row[], key: "p1" | "p2"): number {
  return -rows.reduce((s, r) => {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, r[key]));
    return s + (r.y === 1 ? Math.log(p) : Math.log(1 - p));
  }, 0) / Math.max(1, rows.length);
}
const out = {
  n: N,
  gap,
  fights: rows.length,
  blueWins: rows.filter((r) => r.y === 1).length,
  v1: { brier: brier(rows, "p1"), auc: auc(rows, "p1"), logloss: logLoss(rows, "p1") },
  v2: { brier: brier(rows, "p2"), auc: auc(rows, "p2"), logloss: logLoss(rows, "p2") },
};
console.log(JSON.stringify(out, null, 2));
