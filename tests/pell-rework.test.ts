import { describe, expect, it } from "vitest";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { hasMark } from "../sim/marks.js";
import { effectiveAs } from "../sim/wave1.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

function baseCfg(extra: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(20261220),
    ai_enabled: false,
    ...extra,
  };
}

const ALL_IDS: UnitId[] = [
  "blue:top",
  "blue:jungle",
  "blue:mid",
  "blue:adc",
  "blue:support",
  "red:top",
  "red:jungle",
  "red:mid",
  "red:adc",
  "red:support",
];

function parkOthers(cfg: MatchConfig, keep: UnitId[]): void {
  const keepSet = new Set(keep);
  cfg.unit_overrides ??= {};
  for (const id of ALL_IDS) {
    if (keepSet.has(id)) continue;
    cfg.unit_overrides[id] = {
      ...(cfg.unit_overrides[id] ?? {}),
      x: id.startsWith("blue") ? 1.5 : 22.5,
      y: id.startsWith("blue") ? 1.5 : 13.5,
      spawn_shield_until: 0,
      auto_next_start_t: 999,
    };
  }
}

const PELL = "blue:adc" as UnitId;
const F1 = "red:mid" as UnitId;
const F2 = "red:adc" as UnitId;
const F3 = "red:support" as UnitId;
const F4 = "red:top" as UnitId;

function chainCfg(opts: {
  autoStart?: number;
  castTick?: number;
  cast?: "Q" | "W" | "R";
  T: number;
  disarmTick?: number;
  extraCast?: boolean;
  enemyPos?: Partial<Record<UnitId, { x: number; y: number }>>;
  scriptedDamage?: MatchConfig["scripted_damage"];
}): MatchConfig {
  const pos: Record<string, { x: number; y: number }> = {
    [F1]: { x: 12.5, y: 8 },
    [F2]: { x: 14, y: 8.5 },
    [F3]: { x: 15.5, y: 8 },
    [F4]: { x: 17, y: 8.5 },
  };
  for (const id of [F1, F2, F3, F4] as UnitId[]) {
    if (opts.enemyPos?.[id]) pos[id] = opts.enemyPos[id]!;
  }
  const cfg = baseCfg({
    constants: { MATCH_T: opts.T, SPAWN_SHIELD_S: 0 },
    unit_overrides: {
      [PELL]: {
        champ: "pell",
        x: 10,
        y: 8,
        level: 7,
        hp: 4000,
        spawn_shield_until: 0,
        auto_next_start_t: opts.autoStart ?? 0,
      },
      [F1]: { champ: "brannoch", x: pos[F1]!.x, y: pos[F1]!.y, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      [F2]: { champ: "brannoch", x: pos[F2]!.x, y: pos[F2]!.y, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      [F3]: { champ: "brannoch", x: pos[F3]!.x, y: pos[F3]!.y, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      [F4]: { champ: "brannoch", x: pos[F4]!.x, y: pos[F4]!.y, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
    },
    scripted_casts: opts.cast && opts.castTick !== undefined
      ? [{ tick: opts.castTick, source_id: PELL, skill: opts.cast, aim_x: 18, aim_y: 8, force_hit: true }]
      : [],
    scripted_cc: opts.disarmTick !== undefined
      ? [{ tick: opts.disarmTick, target_id: PELL, kind: "disarm", duration: 8, source_id: F1 }]
      : [],
    scripted_damage: opts.scriptedDamage,
  });
  parkOthers(cfg, [PELL, F1, F2, F3, F4]);
  return cfg;
}

function ricochetHits(events: ReturnType<typeof simulate>["events"]) {
  return events.filter((e) => e.type === "hit" && e.skill_id === "Skip Shot:ricochet");
}

describe("Pell rework - Lock-Keeper Gunner", () => {
  it("P Rhythm stacks via consecutive autos; Q ricochets scale 1/2/3 bounces with stacks", () => {
    const q0 = simulate(chainCfg({ autoStart: 999, T: 1.6, cast: "Q", castTick: 1 }));
    expect(q0.events.some((e) => e.type === "rhythm_stack")).toBe(false);
    expect(ricochetHits(q0.events)).toHaveLength(1);
    const first0 = q0.events.find((e) => e.type === "hit" && e.skill_id === "Skip Shot")!;
    expect(Number(ricochetHits(q0.events)[0]!.raw) / Number(first0.raw)).toBeCloseTo(0.6, 4);

    const q3 = simulate(chainCfg({ T: 2.2, cast: "Q", castTick: 15, disarmTick: 14 }));
    const stacksBefore3 = q3.events.filter((e) => e.type === "rhythm_stack" && e.t < 1.5);
    expect(stacksBefore3.at(-1)?.stacks).toBe(3);
    expect(stacksBefore3.at(-1)?.reset).toBe(false);
    expect(ricochetHits(q3.events)).toHaveLength(2);
    const first3 = q3.events.find((e) => e.type === "hit" && e.skill_id === "Skip Shot")!;
    expect(Number(ricochetHits(q3.events)[0]!.raw) / Number(first3.raw)).toBeCloseTo(0.6, 4);
    expect(Number(ricochetHits(q3.events)[1]!.raw) / Number(first3.raw)).toBeCloseTo(0.4, 4);

    const q5 = simulate(chainCfg({ T: 3.4, cast: "Q", castTick: 25, disarmTick: 24 }));
    const stacksBefore5 = q5.events.filter((e) => e.type === "rhythm_stack" && e.t < 2.5);
    expect(stacksBefore5.at(-1)?.stacks).toBe(5);
    expect(ricochetHits(q5.events)).toHaveLength(3);
    const first5 = q5.events.find((e) => e.type === "hit" && e.skill_id === "Skip Shot")!;
    expect(Number(ricochetHits(q5.events)[0]!.raw) / Number(first5.raw)).toBeCloseTo(0.6, 4);
    expect(Number(ricochetHits(q5.events)[1]!.raw) / Number(first5.raw)).toBeCloseTo(0.45, 4);
    expect(Number(ricochetHits(q5.events)[2]!.raw) / Number(first5.raw)).toBeCloseTo(0.3, 4);
    const hops = q5.events.filter((e) => e.type === "ricochet");
    expect(hops).toHaveLength(3);
    expect(hops.map((h) => h.hit)).toEqual([true, true, true]);
    expect(hops.map((h) => h.damage_pct)).toEqual([0.6, 0.45, 0.3]);
  });

  it("Q hitting her current Rhythm target refreshes the 2.5 s decay timer without changing stacks", () => {
    // Build 5 stacks by t=2.3, then Disarm so autos stop. Q lands at t=4.6 (before
    // the original 4.8 expiry) and refreshes the timer through t=7.1.
    const withQ = simulate(
      chainCfg({
        T: 5.0,
        autoStart: 0,
        cast: "Q",
        castTick: 43,
        disarmTick: 24,
        enemyPos: { [F1]: { x: 12.5, y: 8 }, [F2]: { x: 14, y: 8.5 }, [F3]: { x: 15.5, y: 8 }, [F4]: { x: 17, y: 8.5 } },
      }),
    );
    const baseline = simulate(
      chainCfg({
        T: 5.0,
        autoStart: 0,
        disarmTick: 24,
        enemyPos: { [F1]: { x: 12.5, y: 8 }, [F2]: { x: 14, y: 8.5 }, [F3]: { x: 15.5, y: 8 }, [F4]: { x: 17, y: 8.5 } },
      }),
    );
    expect(withQ.events.some((e) => e.type === "rhythm_refresh" && e.target_id === F1 && e.stacks === 5)).toBe(true);
    const pell = withQ.state.units.find((u) => u.id === PELL)!;
    const basePell = baseline.state.units.find((u) => u.id === PELL)!;
    expect(pell.rhythm_stacks).toBe(5);
    expect(effectiveAs(pell, 5.0)).toBeGreaterThan(effectiveAs(basePell, 5.0));
    expect(basePell.rhythm_stacks).toBe(0);
    expect(baseline.events.some((e) => e.type === "rhythm_reset" && e.reason === "expire")).toBe(true);
    expect(withQ.events.some((e) => e.type === "rhythm_refresh" && e.t > 4.5)).toBe(true);
  });

  it("W Brace grants +30% AS and 15% DR, freezes Rhythm decay, and requires an enemy in auto range", () => {
    const base = simulate(
      chainCfg({ T: 7.0, autoStart: 0, disarmTick: 14 }),
    );
    const braced = simulate(
      chainCfg({ T: 7.0, autoStart: 0, cast: "W", castTick: 15, disarmTick: 14 }),
    );
    const buff = braced.events.find((e) => e.type === "as_buff" && e.skill_id === "Brace");
    expect(buff).toBeDefined();
    expect(buff!.pct).toBeCloseTo(0.3, 5);
    expect(buff!.duration_s).toBeCloseTo(4, 5);
    const drEv = braced.events.find((e) => e.type === "dr_buff" && e.skill_id === "Brace");
    expect(drEv).toBeDefined();
    expect(drEv!.pct).toBeCloseTo(0.15, 5);
    expect(drEv!.duration_s).toBeCloseTo(4, 5);
    const pell = braced.state.units.find((u) => u.id === PELL)!;
    expect(pell.rhythm_stacks).toBe(3);
    expect(braced.events.some((e) => e.type === "rhythm_reset" && e.reason === "expire")).toBe(false);
    expect(base.events.some((e) => e.type === "rhythm_reset" && e.reason === "expire")).toBe(true);

    // DR pin: scripted damage during Brace is 15% lower than without it.
    const drCfg = (cast: boolean): MatchConfig => {
      const cfg = baseCfg({
        constants: { MATCH_T: 1.0, SPAWN_SHIELD_S: 0 },
        unit_overrides: {
          [PELL]: { champ: "pell", x: 10, y: 8, level: 7, hp: 4000, spawn_shield_until: 0, auto_next_start_t: 999 },
          [F1]: { champ: "brannoch", x: 13, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_casts: cast ? [{ tick: 1, source_id: PELL, skill: "W", force_hit: true }] : [],
        scripted_damage: [{ tick: 6, source_id: F1, target_id: PELL, raw: 500 }],
      });
      parkOthers(cfg, [PELL, F1]);
      return cfg;
    };
    const plain = simulate(drCfg(false));
    const drRun = simulate(drCfg(true));
    const plainHit = plain.events.find((e) => e.type === "hit" && e.skill_id === "scripted" && e.target_id === PELL)!;
    const drHit = drRun.events.find((e) => e.type === "hit" && e.skill_id === "scripted" && e.target_id === PELL)!;
    expect(Number(drHit.mitigated)).toBeCloseTo(Number(plainHit.mitigated) * 0.85, 3);

    // Cast gate: no Brace when no enemy is in auto range.
    const noEnemy = baseCfg({
      constants: { MATCH_T: 0.6, SPAWN_SHIELD_S: 0 },
      unit_overrides: {
        [PELL]: { champ: "pell", x: 10, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: PELL, skill: "W", force_hit: true }],
    });
    parkOthers(noEnemy, [PELL]);
    const noCast = simulate(noEnemy);
    expect(noCast.events.some((e) => e.type === "cast_start" && e.skill_id === "Brace")).toBe(false);
  });

  it("R Ricochet Gallery: Lock-Key marks up to 3 champions, spends Rhythm, fires 5-10 bounce shots, and slows at 5 stacks", () => {
    const zero = simulate(
      chainCfg({
        T: 2.4,
        autoStart: 999,
        cast: "R",
        castTick: 1,
        enemyPos: {
          [F1]: { x: 13, y: 8 },
          [F2]: { x: 15, y: 9 },
          [F3]: { x: 15, y: 7 },
          [F4]: { x: 13, y: 11 },
        },
      }),
    );
    const start0 = zero.events.find((e) => e.type === "ricochet_gallery_start")!;
    expect(start0).toBeDefined();
    expect(start0.shots).toBe(5);
    expect(start0.stacks_spent).toBe(0);
    expect(start0.slow_pct).toBe(0);
    expect((start0.target_ids as string[]).length).toBe(3);
    expect(start0.target_ids as string[]).toContain(F1);
    expect(zero.events.filter((e) => e.type === "ricochet_gallery_shot")).toHaveLength(5);
    expect(zero.events.filter((e) => e.type === "hit" && e.skill_id === "Ricochet Gallery:gallery")).toHaveLength(15);
    expect(zero.events.some((e) => e.type === "status_apply" && e.kind === "slow")).toBe(false);
    expect(zero.events.some((e) => e.type === "rhythm_spend")).toBe(false);
    expect(zero.events.find((e) => e.type === "ricochet_gallery_end")?.reason).toBe("expire");

    const full = simulate(
      chainCfg({
        T: 4.8,
        autoStart: 0,
        cast: "R",
        castTick: 25,
        disarmTick: 24,
        enemyPos: {
          [F1]: { x: 13, y: 8 },
          [F2]: { x: 15, y: 9 },
          [F3]: { x: 15, y: 7 },
          [F4]: { x: 13, y: 11 },
        },
      }),
    );
    const start = full.events.find((e) => e.type === "ricochet_gallery_start")!;
    expect(start).toBeDefined();
    expect(start.stacks_spent).toBe(5);
    expect(start.shots).toBe(10);
    expect(start.slow_pct).toBeCloseTo(0.3, 5);
    expect(Number(start.lock_until) - Number(start.t)).toBeCloseTo(2.5, 5);
    const locked = start.target_ids as string[];
    expect(locked).toHaveLength(3);
    expect(locked).toContain(F1);
    const shots = full.events.filter((e) => e.type === "ricochet_gallery_shot");
    expect(shots).toHaveLength(10);
    for (const s of shots) {
      expect((s.target_ids as string[]).slice().sort()).toEqual(locked.slice().sort());
    }
    expect(full.events.filter((e) => e.type === "hit" && e.skill_id === "Ricochet Gallery:gallery")).toHaveLength(30);
    expect(full.events.filter((e) => e.type === "hit" && e.skill_id === "Ricochet Gallery")).toHaveLength(1);
    expect(full.events.filter((e) => e.type === "hit" && e.skill_id === "Ricochet Gallery:gallery" && locked.includes(String(e.target_id))).length).toBe(30);
    const slows = full.events.filter((e) => e.type === "status_apply" && e.kind === "slow" && locked.includes(String(e.target_id)));
    expect(slows).toHaveLength(3);
    for (const s of slows) {
      expect(s.raw_duration).toBeCloseTo(1.8, 5);
    }
    expect(full.events.some((e) => e.type === "rhythm_spend" && e.stacks_spent === 5)).toBe(true);
    const pell = full.state.units.find((u) => u.id === PELL)!;
    expect(pell.rhythm_stacks).toBe(0);
    // Lock marks remain for 2.5 s (still present at MATCH_T 4.8, cast hit 2.9 -> 5.4).
    for (const id of locked as UnitId[]) {
      const u = full.state.units.find((x) => x.id === id)!;
      expect(hasMark(u.marks, "pell_lock", 4.8)).toBe(true);
    }
    expect(full.events.some((e) => e.type === "cast_cancel" && e.skill_id === "Ricochet Gallery")).toBe(false);
    // Gallery is not a channel/root: Pell can still move/attack (no channel_start/root).
    expect(full.events.some((e) => e.type === "channel_start")).toBe(false);
    expect(full.events.some((e) => e.type === "ricochet_gallery_end" && e.reason === "expire")).toBe(true);
  });

  it("R miss: Lock-Key bursts at max range (r 1.8, 70%), starts no Gallery, and does not spend Rhythm", () => {
    const cfg = baseCfg({
      constants: { MATCH_T: 2.0, SPAWN_SHIELD_S: 0 },
      unit_overrides: {
        [PELL]: { champ: "pell", x: 10, y: 8, level: 7, hp: 4000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [F1]: { champ: "brannoch", x: 20, y: 9.2, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: PELL, skill: "R", aim_x: 20, aim_y: 8, force_hit: true }],
    });
    parkOthers(cfg, [PELL, F1]);
    const r = simulate(cfg);
    const fallback = r.events.find((e) => e.type === "ricochet_gallery_fallback");
    expect(fallback).toBeDefined();
    expect(fallback!.x).toBeCloseTo(20, 5);
    expect(fallback!.y).toBeCloseTo(8, 5);
    expect(fallback!.radius).toBeCloseTo(1.8, 5);
    expect(fallback!.pct).toBeCloseTo(0.7, 5);
    expect(fallback!.target_ids as string[]).toContain(F1);
    expect(r.events.some((e) => e.type === "ricochet_gallery_start")).toBe(false);
    expect(r.events.some((e) => e.type === "ricochet_gallery_shot")).toBe(false);
    expect(r.events.some((e) => e.type === "rhythm_spend")).toBe(false);
    const hit = r.events.find((e) => e.type === "hit" && e.skill_id === "Ricochet Gallery" && e.target_id === F1);
    expect(hit).toBeDefined();
    const pell = r.state.units.find((u) => u.id === PELL)!;
    expect(pell.marks.some((m) => m.kind === "pell_lock")).toBe(false);
  });
});
