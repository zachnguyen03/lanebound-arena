/**
 * MOBA Exhibition batch harness.
 *
 * Usage: npx tsx lab/moba-balance.ts --seeds 24
 * Prints duration + side balance for the default matchup, the same lineups
 * with sides swapped, and reads through all 30 champions in rotated lineups.
 *
 * Gate: npx tsx lab/moba-balance.ts --games 400 --jobs 12 [--lineups mirror|random] [--json]
 * Prints blue win rate and movement quality over many games split across processes.
 */
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CHAMPION_IDS, CHAMPIONS } from "../data/champions/defs.js";
import {
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  FOUNTAIN,
  hash01,
  isNavWalkable,
  simulateMoba,
  type MobaChampionFrame,
  type MobaConfig,
  type MobaFrame,
  type MobaResult,
} from "../sim/moba/index.js";

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const n = Number(process.argv[i + 1]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

// ---------------------------------------------------------------------------
// Movement metrics: [hits, samples] pairs so games can be pooled.
// ---------------------------------------------------------------------------

type Count = [number, number];

interface Movement {
  overlap: Count;
  reversals: Count;
  blocked: Count;
  idle: Count;
  home: Count;
}

const ratio = ([hits, samples]: Count): number => (samples > 0 ? hits / samples : 0);

const awayFromFountains = (c: MobaChampionFrame): boolean =>
  Object.values(FOUNTAIN).every((f) => Math.hypot(c.x - f.x, c.y - f.y) > 8);

function overlapCount(frames: MobaFrame[]): Count {
  let overlapping = 0;
  let pairs = 0;
  for (let i = 0; i < frames.length; i += 5) {
    const near = frames[i]!.champions.filter((c) => c.alive && awayFromFountains(c));
    for (let a = 0; a < near.length; a++) {
      for (let b = a + 1; b < near.length; b++) {
        const d = Math.hypot(near[a]!.x - near[b]!.x, near[a]!.y - near[b]!.y);
        if (d > 4) continue;
        pairs++;
        if (d < 0.5) overlapping++;
      }
    }
  }
  return [overlapping, pairs];
}

function reversalCount(frames: MobaFrame[]): Count {
  let reversals = 0;
  let moves = 0;
  const last: Array<{ dx: number; dy: number; len: number } | null> = [];
  for (let i = 1; i < frames.length; i++) {
    frames[i]!.champions.forEach((c, k) => {
      const p = frames[i - 1]!.champions[k]!;
      const dx = c.x - p.x;
      const dy = c.y - p.y;
      const len = Math.hypot(dx, dy);
      // Longer jumps are blinks and respawns, shorter ones are standing still.
      const step = p.alive && c.alive && len >= 0.05 && len <= 1.5 ? { dx, dy, len } : null;
      const before = last[k];
      if (step) {
        moves++;
        if (before && (dx * before.dx + dy * before.dy) / (len * before.len) < -0.3) reversals++;
      }
      last[k] = step;
    });
  }
  return [reversals, moves];
}

function blockedCount(frames: MobaFrame[]): Count {
  let blocked = 0;
  let samples = 0;
  for (const frame of frames) {
    for (const c of frame.champions) {
      if (!c.alive) continue;
      samples++;
      if (!isNavWalkable(c.x, c.y)) blocked++;
    }
  }
  return [blocked, samples];
}

/** A stand this long, within a unit, is a champion doing nothing. */
const IDLE_S = 8;
/** Passive income with room to spare: more than this means something was achieved. */
const IDLE_GOLD_PER_S = 4;

/** [idle runs, match minutes]: the counterweight to overlap and reversals, which standing still improves. */
function idleCount(frames: MobaFrame[]): Count {
  let runs = 0;
  frames[0]?.champions.forEach((_, k) => {
    let start = -1;
    let hit = false;
    const at = (i: number): MobaChampionFrame => frames[i]!.champions[k]!;
    for (let i = 0; i <= frames.length; i++) {
      const c = i < frames.length ? at(i) : null;
      const out = c !== null && c.alive && !c.recall && awayFromFountains(c);
      if (start >= 0 && (!out || Math.hypot(c.x - at(start).x, c.y - at(start).y) > 1)) {
        const from = at(start);
        const to = at(i - 1);
        const s = frames[i - 1]!.t - frames[start]!.t;
        const achieved =
          to.damageToChampions !== from.damageToChampions ||
          to.damageToStructures !== from.damageToStructures ||
          to.cs !== from.cs ||
          to.goldEarned - from.goldEarned > s * IDLE_GOLD_PER_S;
        if (s >= IDLE_S && !achieved && !hit) runs++;
        start = -1;
      }
      if (!out) continue;
      if (start < 0) {
        start = i;
        hit = false;
      } else if (c.hp < at(i - 1).hp) hit = true;
    }
  });
  return [runs, (frames[frames.length - 1]?.t ?? 0) / 60];
}

/** [living samples within 8 units of the own fountain, living samples]: walking home passes every other check. */
function homeCount(frames: MobaFrame[]): Count {
  let near = 0;
  let living = 0;
  for (const f of frames) {
    for (const c of f.champions) {
      if (!c.alive) continue;
      living++;
      if (Math.hypot(c.x - FOUNTAIN[c.team].x, c.y - FOUNTAIN[c.team].y) <= 8) near++;
    }
  }
  return [near, living];
}

export const homeShare = (frames: MobaFrame[]): number => ratio(homeCount(frames));
export const idleRunsPerMatchMinute = (frames: MobaFrame[]): number => ratio(idleCount(frames));
export const overlapShare = (frames: MobaFrame[]): number => ratio(overlapCount(frames));
/** A moving minute is 600 tick moves by one champion. */
export const reversalsPerMovingMinute = (frames: MobaFrame[]): number => ratio(reversalCount(frames)) * 600;
export const blockedShare = (frames: MobaFrame[]): number => ratio(blockedCount(frames));

export function sideWinRate(winners: Array<"blue" | "red" | "draw">): number {
  const blue = winners.filter((w) => w === "blue").length;
  return ratio([blue, blue + winners.filter((w) => w === "red").length]);
}

// ---------------------------------------------------------------------------
// Batch runs
// ---------------------------------------------------------------------------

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
  movement?: Movement;
  picks?: Record<"blue" | "red", string[]>;
}

function summarize(seed: number, config: MobaConfig, withMovement = false): Row {
  const t0 = performance.now();
  const r: MobaResult = simulateMoba(config, { noFrames: !withMovement });
  const ms = performance.now() - t0;
  const row: Row = {
    seed,
    winner: r.state.winner ?? "none",
    reason: r.state.endReason ?? "none",
    durationMin: Number((r.state.t / 60).toFixed(2)),
    kills: r.events.filter((e) => e.type === "champion_killed").length,
    ms: Math.round(ms),
    champsWithItems: r.state.champions.filter((c) => c.items.length >= 2).length,
    maxLevel: Math.max(...r.state.champions.map((c) => c.level)),
  };
  if (withMovement) {
    // renderFrames are lazy: materialise once for all three metrics.
    const frames = Array.from(r.renderFrames);
    row.movement = {
      overlap: overlapCount(frames),
      reversals: reversalCount(frames),
      blocked: blockedCount(frames),
      idle: idleCount(frames),
      home: homeCount(frames),
    };
  }
  return row;
}

function pct(n: number, d: number): string {
  return `${((n / d) * 100).toFixed(1)}%`;
}

const med = (a: number[]) => a[Math.floor(a.length / 2)] ?? 0;

function report(label: string, rows: Row[]): void {
  const b = rows.filter((r) => r.winner === "blue").length;
  const r = rows.filter((r) => r.winner === "red").length;
  const d = rows.filter((row) => row.winner === "draw").length;
  const durs = rows.map((x) => x.durationMin).sort((a, b) => a - b);
  const kills = rows.map((x) => x.kills).sort((a, b) => a - b);
  const ms = rows.map((x) => x.ms).sort((a, b) => a - b);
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

function runSeeds(): void {
  const seedCount = arg("seeds", 24);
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
}

const ROLES = ["top", "jungle", "mid", "adc", "support"] as const;
const MOVEMENT_GAMES = 60;

/** One champion per role, in role order. */
function randomFive(seed: number, side: number): string[] {
  return ROLES.map((role, i) => {
    const pool = CHAMPION_IDS.filter((id) => CHAMPIONS[id]!.default_slot === role);
    return pool[Math.floor(hash01(seed, i, side) * pool.length)]!;
  });
}

function playGame(index: number, lineups: string): Row {
  const seed = 1_000_000 + (index + 1) * 7919;
  const blue = randomFive(seed, 0);
  const red = lineups === "mirror" ? blue : randomFive(seed, 1);
  const row = summarize(seed, { seed, blue: { picks: blue }, red: { picks: red } }, index < MOVEMENT_GAMES);
  return { ...row, picks: { blue, red } };
}

/** 95% Wilson score interval. */
function wilson95(p: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const scale = 1 + (z * z) / n;
  return [(mid - half) / scale, (mid + half) / scale];
}

/** Win rate per champion. A game with the champion on both sides says nothing about it, nor does a draw. */
function championRates(rows: Row[]) {
  return CHAMPION_IDS.map((champ) => {
    const results = rows.flatMap((r) => {
      const blue = r.picks!.blue.includes(champ);
      return r.winner !== "draw" && blue !== r.picks!.red.includes(champ) ? [r.winner === (blue ? "blue" : "red")] : [];
    });
    const winRate = ratio([results.filter(Boolean).length, results.length]);
    return { champ, games: results.length, winRate, ci95: wilson95(winRate, results.length) };
  });
}

async function runGate(): Promise<void> {
  const games = arg("games", 400);
  const jobs = Math.min(arg("jobs", 12), games);
  const i = process.argv.indexOf("--lineups");
  const lineups = i < 0 ? "mirror" : String(process.argv[i + 1]);
  if (lineups !== "mirror" && lineups !== "random") throw new Error(`--lineups must be mirror or random: ${lineups}`);

  // 1-based; 0 is the parent process.
  const shard = arg("shard", 0);
  if (shard > 0) {
    const rows: Row[] = [];
    for (let g = shard - 1; g < games; g += jobs) rows.push(playGame(g, lineups));
    process.stdout.write(JSON.stringify(rows));
    return;
  }

  const shards = await Promise.all(
    Array.from({ length: jobs }, async (_, k) => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        ...process.execArgv,
        fileURLToPath(import.meta.url),
        ...["--games", `${games}`, "--jobs", `${jobs}`, "--lineups", lineups, "--shard", `${k + 1}`],
      ]);
      return JSON.parse(stdout) as Row[];
    }),
  );
  const rows = shards.flat();

  const winners = rows.map((r) => r.winner as "blue" | "red" | "draw");
  const blue = winners.filter((w) => w === "blue").length;
  const red = winners.filter((w) => w === "red").length;
  const rate = sideWinRate(winners);
  const tracked = rows.flatMap((r) => r.movement ?? []);
  const pooled = (key: keyof Movement): number =>
    ratio(tracked.reduce<Count>(([h, n], m) => [h + m[key][0], n + m[key][1]], [0, 0]));
  const sorted = (values: number[]) => values.sort((a, b) => a - b);
  const result = {
    games: rows.length,
    lineups,
    movementGames: tracked.length,
    blue,
    red,
    draws: rows.length - blue - red,
    blueWinRate: rate,
    blueWinRateCi95: wilson95(rate, blue + red),
    overlapShare: pooled("overlap"),
    reversalsPerMovingMinute: pooled("reversals") * 600,
    blockedShare: pooled("blocked"),
    idleRunsPerMatchMinute: pooled("idle"),
    homeShare: pooled("home"),
    medianDurationMin: med(sorted(rows.map((r) => r.durationMin))),
    medianKills: med(sorted(rows.map((r) => r.kills))),
    champions: lineups === "random" ? championRates(rows) : [],
  };

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const [lo, hi] = result.blueWinRateCi95;
  console.log(
    [
      `${lineups} lineups: N=${result.games} blue=${blue} red=${red} draws=${result.draws}`,
      `blue win rate ${pct(rate, 1)} (95% CI ${pct(lo, 1)} to ${pct(hi, 1)})`,
      `movement (${result.movementGames} games): overlap ${pct(result.overlapShare, 1)} | ` +
        `reversals/moving min ${result.reversalsPerMovingMinute.toFixed(1)} | blocked ${pct(result.blockedShare, 1)} | ` +
        `idle runs/match min ${result.idleRunsPerMatchMinute.toFixed(2)} | near own fountain ${pct(result.homeShare, 1)}`,
      `median duration ${result.medianDurationMin.toFixed(1)} min | median kills ${result.medianKills}`,
      ...result.champions.map(
        (c) => `${c.champ.padEnd(9)} ${pct(c.winRate, 1)} of ${c.games} (95% CI ${pct(c.ci95[0], 1)} to ${pct(c.ci95[1], 1)})`,
      ),
    ].join("\n"),
  );
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--games")) void runGate();
  else runSeeds();
}
