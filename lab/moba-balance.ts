/**
 * MOBA Exhibition batch harness.
 *
 * Usage: npx tsx lab/moba-balance.ts --seeds 24
 * Prints duration + side balance for the default matchup, the same lineups
 * with sides swapped, and reads through all 30 champions in rotated lineups.
 */
import { CHAMPION_IDS } from "../data/champions/defs.js";
import {
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  simulateMoba,
  type MobaConfig,
  type MobaResult,
} from "../sim/moba/index.js";

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const n = Number(process.argv[i + 1]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const seedCount = arg("seeds", 24);
const picksBlue = [...DEFAULT_BLUE_PICKS];
const picksRed = [...DEFAULT_RED_PICKS];

interface Row {
  seed: number;
  winner: string;
  reason: string;
  durationMin: number;
  kills: number;
  ms: number;
  champsWithItems: number;
  maxLevel: number;
}

function summarize(seed: number, config: MobaConfig): Row {
  const t0 = performance.now();
  const r: MobaResult = simulateMoba(config, { noFrames: true });
  const ms = performance.now() - t0;
  return {
    seed,
    winner: r.state.winner ?? "none",
    reason: r.state.endReason ?? "none",
    durationMin: Number((r.state.t / 60).toFixed(2)),
    kills: r.events.filter((e) => e.type === "champion_killed").length,
    ms: Math.round(ms),
    champsWithItems: r.state.champions.filter((c) => c.items.length >= 2).length,
    maxLevel: Math.max(...r.state.champions.map((c) => c.level)),
  };
}

function pct(n: number, d: number): string {
  return `${((n / d) * 100).toFixed(1)}%`;
}

function report(label: string, rows: Row[]): void {
  const b = rows.filter((r) => r.winner === "blue").length;
  const r = rows.filter((r) => r.winner === "red").length;
  const d = rows.filter((row) => row.winner === "draw").length;
  const durs = rows.map((x) => x.durationMin).sort((a, b) => a - b);
  const kills = rows.map((x) => x.kills).sort((a, b) => a - b);
  const ms = rows.map((x) => x.ms).sort((a, b) => a - b);
  const med = (a: number[]) => a[Math.floor(a.length / 2)] ?? 0;
  const p90 = (a: number[]) => a[Math.min(a.length - 1, Math.floor(a.length * 0.9))] ?? 0;
  const nexusEnds = rows.filter((row) => row.reason === "nexus").length;
  const hardCaps = rows.filter((row) => row.reason.startsWith("hard_cap")).length;
  const allLevel8 = rows.filter((row) => row.maxLevel >= 8).length;
  console.log(
    `${label}: N=${rows.length} blue=${b} (${pct(b, rows.length)}) red=${r} (${pct(r, rows.length)}) draws=${d} | ` +
      `nexusEnds=${nexusEnds} hardCaps=${hardCaps} | duration min/median/p90/max=${durs[0]?.toFixed(1)}/${med(durs).toFixed(1)}/${p90(durs).toFixed(1)}/${durs[durs.length - 1]?.toFixed(1)} | ` +
      `kills median=${med(kills)} | sim ms median/p90=${med(ms)}/${p90(ms)} | maxLevel>=8 ${pct(allLevel8, rows.length)}`,
  );
}

const defaultRows: Row[] = [];
const mirrorLineups = JSON.stringify(picksBlue) === JSON.stringify(picksRed);
for (let s = 1; s <= seedCount; s++) {
  defaultRows.push(
    summarize(s, {
      seed: 1_000_000 + s * 7919,
      blue: { picks: picksBlue },
      red: { picks: picksRed },
    }),
  );
}
report(mirrorLineups ? "default lineup (mirror)" : "default lineup", defaultRows);

// Cover all 30 champions in rotated lineups, then run the same matchups with sides swapped.
// The swapped run measures side bias without the default mirror lineup masking it.
const rotationRows: Row[] = [];
const swappedRotationRows: Row[] = [];
const ids = [...CHAMPION_IDS];
for (let m = 0; m < 6; m++) {
  const blue: string[] = [];
  const red: string[] = [];
  for (let k = 0; k < 5; k++) {
    blue.push(ids[(m * 10 + k) % ids.length]!);
    red.push(ids[(m * 10 + 5 + k) % ids.length]!);
  }
  rotationRows.push(
    summarize(m + 1, {
      seed: 2_000_000 + m * 3571,
      blue: { picks: blue },
      red: { picks: red },
    }),
  );
  swappedRotationRows.push(
    summarize(m + 1, {
      seed: 2_000_000 + m * 3571,
      blue: { picks: red },
      red: { picks: blue },
    }),
  );
}
report("all-30 rotation", rotationRows);
report("all-30 rotation swapped sides", swappedRotationRows);
