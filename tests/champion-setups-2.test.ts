/**
 * Champion setups, batch 2: Lock-Tide carries allies (Torun R), Turncoat on an ally (Ivo R), Smoke Drink cloud (Calder W),
 * Huntress Trophies / mark autos / AS-scaled R, Maelis Prism Charge / ATK scaling / Duskburst refund.
 * Scripted, AI off unless a test says otherwise; deterministic.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONSTANTS, defaultEvenConfig, evenOvrConfig, simulate } from "../sim/index.js";
import { SANDBOX_KIT_PATCH, withKitPatch } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { abilityFor } from "../sim/ability_mods.js";
import { asScaleMult } from "../sim/cast.js";
import { smokeBlocks } from "../sim/wave2.js";
import { abilityBaseRaw } from "../sim/formula.js";
import { statsAtLevel, skillScale } from "../sim/stats.js";
import { evaluateCastPolicy } from "../sim/ai/cast_policy.js";
import { brainDecide } from "../sim/ai/brain.js";
import { CHAMPIONS } from "../data/champions/defs.js";
import { KITS } from "../data/champions/kits.js";
import type { MatchConfig, MatchState, SimEvent, UnitId } from "../sim/types.js";

type Spot = { champ: string; x: number; y: number; level?: number; hp?: number; auto?: boolean; as?: number };
type Cast = { tick: number; src: UnitId; skill: "Q" | "W" | "R"; target?: UnitId; aim?: [number, number] };

const ALL: UnitId[] = [
  "blue:top", "blue:jungle", "blue:mid", "blue:adc", "blue:support",
  "red:top", "red:jungle", "red:mid", "red:adc", "red:support",
] as UnitId[];

function run(
  spots: Partial<Record<UnitId, Spot>>,
  casts: Cast[],
  T: number,
  extra: Partial<MatchConfig> = {},
  damage: NonNullable<MatchConfig["scripted_damage"]> = [],
) {
  const overrides: NonNullable<MatchConfig["unit_overrides"]> = {};
  for (const id of ALL) {
    const s = spots[id];
    overrides[id] = s
      ? {
          champ: s.champ, x: s.x, y: s.y, level: s.level ?? 7, hp: s.hp ?? 6000, spawn_shield_until: 0,
          auto_next_start_t: s.auto ? 0 : 999, ...(s.as ? { as: s.as } : {}),
        }
      : { x: id.startsWith("blue") ? 1.5 : 22.5, y: 1.5, spawn_shield_until: 0, auto_next_start_t: 999 };
  }
  const cfg: MatchConfig = {
    ...defaultEvenConfig(20261214),
    ai_enabled: false,
    forced_clock_end: true,
    constants: { MATCH_T: T },
    kit_patch: SANDBOX_KIT_PATCH,
    debug_pos: true,
    unit_overrides: overrides,
    scripted_damage: damage,
    scripted_casts: casts.map((k) => ({
      tick: k.tick,
      source_id: k.src,
      skill: k.skill,
      ...(k.target ? { target_id: k.target } : {}),
      ...(k.aim ? { aim_x: k.aim[0], aim_y: k.aim[1] } : {}),
      force_hit: true,
    })),
    ...extra,
  };
  const r = simulate(cfg);
  const ev = r.events;
  return {
    r,
    ev,
    of: (type: string) => ev.filter((e) => e.type === type),
    posAt: (id: UnitId, tick: number) => ev.filter((e) => e.type === "pos" && e.unit_id === id && e.tick === tick).pop(),
    ccOn: (id: UnitId, kind: string) => ev.filter((e) => e.type === "status_apply" && e.target_id === id && e.kind === kind),
    unit: (id: UnitId) => r.state.units.find((u) => u.id === id)!,
  };
}
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const C = { ...DEFAULT_CONSTANTS, ...SANDBOX_CONSTANTS };
const opts = (focusId: UnitId | null, extra: object = {}) =>
  ({ c: C, focusId, commit: "engage", tactic: "hunt", aTrue: 1, ignorePerception: true, ...extra }) as Parameters<typeof evaluateCastPolicy>[2];

describe("Lock-Tide (Torun R) carries allies", () => {
  const torun = "blue:top" as UnitId;
  const ally = "blue:jungle" as UnitId;
  const side = "blue:mid" as UnitId;
  const foe = "red:mid" as UnitId;
  const spots = {
    [torun]: { champ: "torun", x: 6, y: 8 },
    [ally]: { champ: "huntress", x: 9, y: 8 },
    [side]: { champ: "maelis", x: 9, y: 12 }, // well outside the 2.4-wide path
    [foe]: { champ: "kerrig", x: 11, y: 8 },
  } as Record<UnitId, Spot>;

  it("an ally in the path rides the wave to its end, takes no damage; the enemy is still stunned; an ally off the path stays", () => {
    const t = run(spots, [{ tick: 3, src: torun, skill: "R", aim: [14, 8] }, { tick: 10, src: ally, skill: "W", aim: [9, 9] }], 3);
    const carry = t.of("carry_start");
    expect(carry.length).toBe(1);
    expect(carry[0]).toMatchObject({ source_id: torun, unit_id: ally });
    const end = { x: 6 + 8.2, y: 8 };
    expect(dist(carry[0] as any, end)).toBeLessThan(0.05);
    expect(t.of("carry_end")[0]).toMatchObject({ unit_id: ally });
    // pos is interpolated: mid-flight between the start and the end, final pose at the end.
    const s = Number(carry[0]!.tick);
    const mid = Number(t.posAt(ally, s + 2)!.x);
    expect(mid).toBeGreaterThan(9.5);
    expect(mid).toBeLessThan(14);
    expect(dist(t.posAt(ally, s + 8)! as any, end)).toBeLessThan(0.05);
    // No damage to the ally (or anything but the enemy), cannot act while carried.
    expect(t.of("hit").filter((h) => h.target_id === ally).length).toBe(0);
    expect(t.of("cast_start").filter((e) => e.unit_id === ally).length).toBe(0);
    // Enemy: damage and the stun, as before.
    expect(t.of("hit").some((h) => h.target_id === foe && h.skill_id === "Lock-Tide")).toBe(true);
    expect(t.ccOn(foe, "stun")[0]).toMatchObject({ source_id: torun, raw_duration: 1.25 });
    // The off-path ally did not move.
    expect(dist(t.posAt(side, 30)! as any, { x: 9, y: 12 })).toBeLessThan(0.05);
  });

  it("works alone: no ally, the wave still stuns the enemy and nothing is carried", () => {
    const t = run({ [torun]: spots[torun]!, [foe]: spots[foe]! } as Record<UnitId, Spot>, [{ tick: 3, src: torun, skill: "R", aim: [14, 8] }], 2);
    expect(t.of("carry_start").length).toBe(0);
    expect(t.ccOn(foe, "stun").length).toBe(1);
  });

  it("AI: a wave that was going to fire is aimed so that it carries an ally (generic carry rule)", () => {
    // Two enemies 3 apart; the ally stands in the line to the lower one only. Focus is the upper one.
    const high = "red:mid" as UnitId;
    const low = "red:adc" as UnitId;
    const geo = (allyAt: [number, number]) =>
      ({
        [torun]: { champ: "torun", x: 8, y: 8 },
        [ally]: { champ: "huntress", x: allyAt[0], y: allyAt[1] },
        [high]: { champ: "kerrig", x: 13, y: 6.5 },
        [low]: { champ: "kerrig", x: 13, y: 9.5 },
      }) as Record<UnitId, Spot>;
    const aimFor = (allyAt: [number, number]) => {
      const st = run(geo(allyAt), [], 0.3).r.state;
      const me = st.units.find((u) => u.id === torun)!;
      me.cd_r = 0;
      const p = evaluateCastPolicy(st, me, opts(high));
      return p && p.skill === "R" ? p : null;
    };
    const plain = aimFor([8, 12]); // ally nowhere near either line: keeps the original aim (the focus)
    expect(plain, "Lock-Tide fires").not.toBeNull();
    expect(plain!.aim_y!).toBeLessThan(8);
    const carried = aimFor([11, 9.2]); // in the line to the lower enemy only
    expect(carried).not.toBeNull();
    expect(carried!.aim_y!).toBeGreaterThan(8);
  });
});

describe("Turncoat (Ivo R) on an ally", () => {
  const ivo = "blue:top" as UnitId;
  const ally = "blue:mid" as UnitId;
  const foe = "red:mid" as UnitId;
  const spots = {
    [ivo]: { champ: "ivo", x: 6, y: 8 },
    [ally]: { champ: "huntress", x: 10.5, y: 8 },
    [foe]: { champ: "kerrig", x: 14, y: 8 },
  } as Record<UnitId, Spot>;

  it("swaps places with the ally within the same range; ally gets 20% DR for 3 s, no root, no damage", () => {
    const t = run(spots, [{ tick: 3, src: ivo, skill: "R", target: ally }], 3);
    const sw = t.of("swap")[0]!;
    expect(sw).toMatchObject({ source_id: ivo, target_id: ally });
    expect(dist(t.posAt(ivo, 25)! as any, { x: 10.5, y: 8 })).toBeLessThan(0.05);
    expect(dist(t.posAt(ally, 25)! as any, { x: 6, y: 8 })).toBeLessThan(0.05);
    expect(t.of("dr_buff").find((e) => e.unit_id === ally)).toMatchObject({ source_id: ivo, pct: 0.2, duration_s: 3 });
    expect(t.ccOn(ally, "root").length).toBe(0);
    expect(t.of("hit").filter((h) => h.target_id === ally).length).toBe(0);
    // Same range (6.0): 6.5 away is refused.
    const far = run({ ...spots, [ally]: { champ: "huntress", x: 12.6, y: 8 } }, [{ tick: 3, src: ivo, skill: "R", target: ally }], 1);
    expect(far.of("cast_start").length).toBe(0);
  });

  it("the 20% damage reduction is real and lasts 3 s", () => {
    // Enemy Keen Bolt (forced hit) at 2 s: swapped ally at x=6 vs an unswapped control at x=10.5, both 7.5 tiles from the shooter.
    const shooter = { champ: "huntress", x: 13.5, y: 8 };
    const bolt = (aim: [number, number]): Cast => ({ tick: 20, src: foe, skill: "Q", aim });
    const dmg = (t: ReturnType<typeof run>) => t.of("hit").find((e) => e.skill_id === "Keen Bolt" && e.target_id === ally)!.mitigated as number;
    const ctrl = run({ ...spots, [foe]: shooter }, [bolt([10.5, 8])], 3);
    const swapped = run({ ...spots, [foe]: shooter }, [{ tick: 3, src: ivo, skill: "R", target: ally }, bolt([6, 8])], 3);
    expect(dmg(swapped) / dmg(ctrl)).toBeCloseTo(0.8, 6);
    // Window: granted at the swap, gone 3 s later.
    const b = run(spots, [{ tick: 3, src: ivo, skill: "R", target: ally }], 2.5).unit(ally).dr_buffs?.find((x) => x.source === "Turncoat");
    expect(b?.pct).toBe(0.2);
    const sw = Number(run(spots, [{ tick: 3, src: ivo, skill: "R", target: ally }], 2.5).of("swap")[0]!.t);
    expect(Number(b!.until) - sw).toBeCloseTo(3, 6);
    expect(!!run(spots, [{ tick: 3, src: ivo, skill: "R", target: ally }], 5).unit(ally).dr_buffs?.some((x) => x.source === "Turncoat")).toBe(false);
  });

  it("enemy target is unchanged: swap, damage and the 1.8 s root", () => {
    const t = run({ ...spots, [foe]: { champ: "kerrig", x: 10.5, y: 8 } }, [{ tick: 3, src: ivo, skill: "R", target: foe }], 3);
    expect(t.of("swap")[0]).toMatchObject({ source_id: ivo, target_id: foe });
    expect(t.ccOn(foe, "root")[0]).toMatchObject({ source_id: ivo, raw_duration: 1.8 });
    expect(t.of("hit").some((h) => h.target_id === foe && h.skill_id === "Turncoat")).toBe(true);
    expect(t.of("dr_buff").length).toBe(0);
  });

  it("AI rescue: a focused ally under 35% HP, closer to the enemy than Ivo, is swapped back; otherwise no rescue", () => {
    const geo = (hpFrac: number, allyX: number) =>
      ({
        [ivo]: { champ: "ivo", x: 7, y: 8 },
        [ally]: { champ: "huntress", x: allyX, y: 8, hp: 1000 * hpFrac },
        [foe]: { champ: "kerrig", x: 13, y: 8 },
      }) as Record<UnitId, Spot>;
    const propose = (hpFrac: number, allyX: number) => {
      const st = run(geo(hpFrac, allyX), [], 0.3).r.state;
      const me = st.units.find((u) => u.id === ivo)!;
      const a = st.units.find((u) => u.id === ally)!;
      a.max_hp = 1000;
      a.hp = 1000 * hpFrac;
      st.units.find((u) => u.id === foe)!.ai_target_id = ally;
      me.cd_r = 0;
      return evaluateCastPolicy(st, me, opts(foe));
    };
    expect(propose(0.3, 11)).toMatchObject({ skill: "R", target_id: ally });
    expect(propose(0.6, 11)?.target_id).not.toBe(ally); // healthy ally: no rescue
    expect(propose(0.3, 5)?.target_id).not.toBe(ally); // ally already behind Ivo: no rescue
  });
});

describe("Smoke Drink (Calder W)", () => {
  const calder = "blue:mid" as UnitId;
  const ally = "blue:adc" as UnitId;
  const out = "red:top" as UnitId;
  const inn = "red:jungle" as UnitId;
  const spots = {
    [calder]: { champ: "calder", x: 8, y: 8, hp: 3000 },
    [ally]: { champ: "huntress", x: 9, y: 8.5 },
    [out]: { champ: "ivo", x: 14, y: 8 }, // outside the 2.2 cloud, Turncoat reach 6 to the ally
    [inn]: { champ: "ivo", x: 9.8, y: 8.2 }, // inside the cloud
  } as Record<UnitId, Spot>;
  const W: Cast = { tick: 3, src: calder, skill: "W" };
  const Rout = (tick: number): Cast => ({ tick, src: out, skill: "R", target: ally });
  const Rin = (tick: number): Cast => ({ tick, src: inn, skill: "R", target: ally });

  it("still heals the caster and puts a 2.2-tile, 3 s cloud at its position", () => {
    const t = run({ ...spots, [calder]: { champ: "calder", x: 8, y: 8, hp: 1000 } }, [W], 2);
    expect(t.of("smoke_start")[0]).toMatchObject({ unit_id: calder, x: 8, y: 8, radius: 2.2, duration_s: 3 });
    expect(t.of("heal").some((h) => h.target_id === calder)).toBe(true);
  });

  it("a targeted skill from outside the cloud cannot pick an ally inside it; from inside it can; without smoke it can", () => {
    expect(run(spots, [Rout(5)], 2).of("cast_start").filter((e) => e.unit_id === out).length).toBe(1); // no smoke: legal
    expect(run(spots, [W, Rout(8)], 2).of("cast_start").filter((e) => e.unit_id === out).length).toBe(0); // smoked: refused
    expect(run(spots, [W, Rin(8)], 2).of("cast_start").filter((e) => e.unit_id === inn).length).toBe(1); // inside the cloud: allowed
  });

  it("area skills still hit units inside the cloud", () => {
    // Red Maelis Q (line) from outside, aimed through the ally.
    const sp = { ...spots, [out]: { champ: "maelis", x: 14, y: 8.5 } } as Record<UnitId, Spot>;
    const t = run(sp, [W, { tick: 8, src: out, skill: "Q", aim: [9, 8.5] }], 2);
    expect(t.of("hit").some((h) => h.source_id === out && h.target_id === ally && h.skill_id === "Prism Split")).toBe(true);
  });

  it("autos from outside cannot pick a smoked unit; control: they do without the cloud", () => {
    const sp = { ...spots, [out]: { champ: "huntress", x: 14.2, y: 8.5, auto: true } } as Record<UnitId, Spot>;
    // Autos already launched when the cloud appears may still land; count those fired after it (0.5 s of margin).
    const autosOn = (t: ReturnType<typeof run>, from: number) => t.of("hit").filter((h) => h.source_id === out && h.skill_id === "auto" && h.target_id === ally && Number(h.t) > from).length;
    expect(autosOn(run(sp, [], 2.5), 1.0)).toBeGreaterThan(0);
    expect(autosOn(run(sp, [W], 2.5), 1.0)).toBe(0);
  });

  it("the cloud lasts 3 s (targeting is legal again after it)", () => {
    // W lands ~0.5 s, ends ~3.5 s: refused at 2.5 s, allowed at 4.1 s.
    expect(run(spots, [W, Rout(25)], 3.5).of("cast_start").filter((e) => e.unit_id === out).length).toBe(0);
    expect(run(spots, [W, Rout(41)], 5).of("cast_start").filter((e) => e.unit_id === out).length).toBe(1);
  });

  it("enemy AI retargets: with the ally smoked, brainDecide does not pick it; units inside the cloud are targeted normally", () => {
    const sp = { ...spots, [out]: { champ: "huntress", x: 14, y: 8.5 }, "blue:top": { champ: "torun", x: 11.2, y: 4 } } as Record<UnitId, Spot>;
    const st: MatchState = run(sp, [W], 1.2).r.state;
    const attacker = st.units.find((u) => u.id === out)!;
    const smoked = st.units.find((u) => u.id === ally)!;
    expect(smokeBlocks(st, attacker, smoked)).toBe(true);
    const mk = (focusId: UnitId | null) =>
      brainDecide(st, attacker, {
        c: C, commit: "engage", focusId, peelDiverId: null, peeling: false, chase: null, tactic: "hunt",
        fightIds: [ally, "blue:top" as UnitId, calder, out], intentTarget: {}, coachFocusSlot: null, aTrue: 1, seenAt: {}, ignorePerception: true,
      } as unknown as Parameters<typeof brainDecide>[2]).target_id;
    expect(mk(ally)).not.toBe(ally); // focus is smoked: falls through to another target
    const near = st.units.find((u) => u.id === inn)!; // an attacker inside the cloud is not blocked
    expect(smokeBlocks(st, near, smoked)).toBe(false);
  });

  it("AI: Calder casts it when a nearby ally is focused from outside, and not for no reason", () => {
    const st = run({ ...spots, [out]: { champ: "huntress", x: 14, y: 8 } }, [], 0.3).r.state;
    const me = st.units.find((u) => u.id === calder)!;
    me.cd_w = 0;
    const hunter = st.units.find((u) => u.id === out)!;
    // No enemy aims at the ally (self HP is full, so the old heal rule is silent too).
    expect(evaluateCastPolicy(st, me, opts(null, { commit: "hold" }))?.skill).not.toBe("W");
    hunter.ai_target_id = ally;
    expect(evaluateCastPolicy(st, me, opts(null, { commit: "hold" }))).toMatchObject({ skill: "W" });
  });
});

describe("Huntress: Trophies, mark autos, Horizon Volley", () => {
  const hun = "blue:adc" as UnitId;
  const reds = ["red:top", "red:jungle", "red:mid", "red:adc", "red:support"] as UnitId[];

  it("Trophies: +2.5% ATK per champion kill, stops at 8 stacks, kept through death", () => {
    const spots: Partial<Record<UnitId, Spot>> = { [hun]: { champ: "huntress", x: 6, y: 8 } };
    reds.forEach((id, i) => (spots[id] = { champ: "kerrig", x: 20, y: 2 + i, hp: 100 }));
    const kill = (tick: number) => reds.map((id) => ({ tick, source_id: hun, target_id: id, raw: 99999 }));
    // 5 kills at 1 s, 5 more at 25 s (after the 16.5 s respawn), 2 more at 50 s; Huntress dies at 40 s and respawns.
    const dmg = [...kill(10), ...kill(250), ...kill(500).slice(0, 2), { tick: 400, source_id: reds[0]!, target_id: hun, raw: 99999 }];
    const t = run(spots, [], 60, {}, dmg);
    const stacks = t.of("trophy").filter((e) => e.unit_id === hun).map((e) => e.stacks);
    expect(stacks).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); // 12 kills, capped at 8
    const u = t.unit(hun);
    expect(u.trophies).toBe(8);
    expect(t.of("death").some((e) => e.unit_id === hun)).toBe(true);
    expect(u.alive).toBe(true);
    expect(u.stats.atk).toBeCloseTo(statsAtLevel("huntress", u.level).atk * 1.2, 6);
  });

  it("Trophies: kills only - an assist gives no stack, the last-hitter gets one", () => {
    const spots: Partial<Record<UnitId, Spot>> = { [hun]: { champ: "huntress", x: 6, y: 8 }, "blue:mid": { champ: "kerrig", x: 7, y: 8 }, "red:mid": { champ: "kerrig", x: 20, y: 8, hp: 100 } };
    const t = run(spots, [], 4, {}, [
      { tick: 5, source_id: hun, target_id: "red:mid" as UnitId, raw: 10 },
      { tick: 10, source_id: "blue:mid" as UnitId, target_id: "red:mid" as UnitId, raw: 99999 },
    ]);
    expect(t.unit(hun).trophies).toBeUndefined(); // assist only: no stack
    expect(t.unit("blue:mid" as UnitId).trophies).toBeUndefined(); // Kerrig has no Trophies passive
    // The last-hitter gets it.
    const k = run(spots, [], 4, {}, [{ tick: 10, source_id: hun, target_id: "red:mid" as UnitId, raw: 99999 }]);
    expect(k.unit(hun).trophies).toBe(1);
  });

  it("Keen Bolt: autos on a marked target deal +15% and do not consume the mark; unmarked autos do not", () => {
    const spots = { [hun]: { champ: "huntress", x: 6, y: 8, level: 1, auto: true }, "red:mid": { champ: "torun", x: 11, y: 8, level: 1 } } as Record<UnitId, Spot>;
    const t = run(spots, [{ tick: 20, src: hun, skill: "Q", aim: [11, 8] }], 6);
    const markAt = Number(t.of("mark_apply")[0]!.t);
    const atk = statsAtLevel("huntress", 1).atk;
    const autos = t.of("hit").filter((h) => h.source_id === hun && h.skill_id === "auto" && !h.crit);
    const before = autos.filter((h) => Number(h.t) < markAt - 0.01);
    const after = autos.filter((h) => Number(h.t) > markAt + 0.01 && Number(h.t) < markAt + 3.9);
    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    for (const h of before) expect(h.raw).toBeCloseTo(atk, 6);
    for (const h of after) expect(h.raw).toBeCloseTo(atk * 1.15, 6);
    expect(t.of("mark_consume").length).toBe(0);
  });

  it("Horizon Volley scales with attack speed (x current / L1 base) and caps at x1.5", () => {
    const base = CHAMPIONS.huntress!.l1.as;
    const st = run({ [hun]: { champ: "huntress", x: 6, y: 8 } }, [], 0.3).r.state;
    const u = st.units.find((x) => x.id === hun)!;
    const ab = abilityFor(u, "R");
    u.stats.as = base;
    expect(asScaleMult(ab, u, 0)).toBeCloseTo(1, 9);
    u.stats.as = base * 1.25;
    expect(asScaleMult(ab, u, 0)).toBeCloseTo(1.25, 9);
    u.stats.as = base * 2.6;
    expect(asScaleMult(ab, u, 0)).toBe(1.5);
    // Other skills are untouched.
    expect(asScaleMult(abilityFor(u, "Q"), u, 0)).toBe(1);
    // Through the loop: the hit is the formula times the multiplier (patched run vs the same run with the scaling removed).
    const R: Cast = { tick: 3, src: hun, skill: "R", aim: [11, 8] };
    const sp = (level: number) => ({ [hun]: { champ: "huntress", x: 6, y: 8, level }, "red:mid": { champ: "torun", x: 11, y: 8, level: 7 } }) as Record<UnitId, Spot>;
    const hitRaw = (level: number, noScale: boolean) => {
      const kp = noScale ? { ...SANDBOX_KIT_PATCH, huntress: { R: { as_scaling: { cap: 1 } } } } : SANDBOX_KIT_PATCH;
      const t = run(sp(level), [R], 2, { kit_patch: kp as never });
      return t.of("hit").find((h) => h.skill_id === "Horizon Volley")!.raw as number;
    };
    for (const [level, as] of [[7, statsAtLevel("huntress", 7).as], [10, statsAtLevel("huntress", 10).as]] as const) {
      expect(hitRaw(level, false) / hitRaw(level, true)).toBeCloseTo(Math.min(1.5, as / base), 6);
    }
    expect(Math.min(1.5, statsAtLevel("huntress", 10).as / base)).toBe(1.5); // L10 is capped
  });
});

describe("Maelis: Prism Charge, ATK scaling, Duskburst refund", () => {
  const mae = "blue:adc" as UnitId;
  const foe = "red:mid" as UnitId;

  it("Prism Charge: every auto takes 0.35 s off Q's remaining cooldown", () => {
    const sp = (auto: boolean) => ({ [mae]: { champ: "maelis", x: 6, y: 8, level: 1, auto }, [foe]: { champ: "torun", x: 11, y: 8, level: 7 } }) as Record<UnitId, Spot>;
    const Q: Cast = { tick: 3, src: mae, skill: "Q", aim: [11, 8] };
    const none = run(sp(false), [Q], 4);
    const autos = run(sp(true), [Q], 4);
    const n = autos.of("prism_charge").length;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(none.of("prism_charge").length).toBe(0);
    // Q is still on cooldown in both runs, so the difference is exactly n x 0.35 s.
    expect(none.unit(mae).cd_q).toBeGreaterThan(0.1);
    expect(none.unit(mae).cd_q - autos.unit(mae).cd_q).toBeCloseTo(0.35 * n, 6);
    // Each event reports the cooldown after the cut.
    for (const e of autos.of("prism_charge")) expect(Number(e.cd_q)).toBeGreaterThanOrEqual(0);
  });

  it("Prism Split / Duskburst scale with ATK as magic damage (plain and sandbox-patched kits)", () => {
    const s = statsAtLevel("maelis", 1);
    expect(abilityBaseRaw(KITS.maelis!.Q, s.atk, s.pow)).toBeCloseTo(160 + 1.85 * s.atk, 6);
    expect(abilityBaseRaw(KITS.maelis!.R, s.atk, s.pow)).toBeCloseTo(350 + 2.35 * s.atk, 6);
    withKitPatch(SANDBOX_KIT_PATCH, () => {
      expect(abilityBaseRaw(KITS.maelis!.Q, s.atk, s.pow)).toBeCloseTo(155 + 1.85 * s.atk, 6);
    });
    expect(KITS.maelis!.Q.school).toBe("magic");
    expect(KITS.maelis!.R.school).toBe("magic");
    // And through the real loop at level 1 (hit raw = patched base x skill_scale(1)).
    const t = run({ [mae]: { champ: "maelis", x: 6, y: 8, level: 1 }, [foe]: { champ: "torun", x: 11, y: 8, level: 7 } }, [{ tick: 3, src: mae, skill: "Q", aim: [11, 8] }], 2);
    const h = t.of("hit").find((e) => e.skill_id === "Prism Split")!;
    expect(h.raw as number).toBeCloseTo((155 + 1.85 * s.atk) * skillScale(1), 6);
  });

  const killSpots = (hp: number) => ({ [mae]: { champ: "maelis", x: 6, y: 8 }, [foe]: { champ: "kerrig", x: 11, y: 8, hp } }) as Record<UnitId, Spot>;

  it("Duskburst: a champion kill by the skill refunds 50% of its cooldown", () => {
    const t = run(killSpots(50), [{ tick: 3, src: mae, skill: "R", aim: [11, 8] }], 3);
    const ref = t.of("kill_refund")[0]!;
    expect(ref).toMatchObject({ unit_id: mae, skill_id: "Duskburst" });
    // R is 50 s in the sandbox kit; refund 25 s of it (minus the ~0.6 s already elapsed).
    expect(Number(ref.cd_r)).toBeGreaterThan(25 - 1);
    expect(Number(ref.cd_r)).toBeLessThan(25 + 0.01);
    expect(t.unit(mae).cd_r).toBeLessThan(25);
  });

  it("no refund when Duskburst does not kill, or when something else lands the kill", () => {
    expect(run(killSpots(6000), [{ tick: 3, src: mae, skill: "R", aim: [11, 8] }], 3).of("kill_refund").length).toBe(0);
    const q = run(killSpots(50), [{ tick: 3, src: mae, skill: "Q", aim: [11, 8] }], 3);
    expect(q.of("death").some((e) => e.unit_id === foe)).toBe(true);
    expect(q.of("kill_refund").length).toBe(0);
  });
});

describe("determinism with all five champions in play", () => {
  it("same seed twice gives the same digest, and the new mechanics fire", () => {
    const cfg = (): MatchConfig => ({
      ...evenOvrConfig(5),
      objectives: { mode: "points" },
      teamfight: { ...TEAMFIGHT_R3 },
      attr_scaling: true,
      constants: { ...SANDBOX_CONSTANTS },
      kit_patch: SANDBOX_KIT_PATCH,
      unit_overrides: {
        "blue:top": { champ: "torun" },
        "blue:jungle": { champ: "ivo" },
        "blue:mid": { champ: "calder" },
        "blue:adc": { champ: "huntress" },
        "blue:support": { champ: "maelis" },
      },
    });
    const a = simulate(cfg());
    const b = simulate(cfg());
    expect(a.digest).toBe(b.digest);
    const types = new Set(a.events.map((e: SimEvent) => e.type));
    for (const k of ["smoke_start", "prism_charge", "trophy"]) expect(types.has(k), k).toBe(true);
  });
});

describe("Phase 3 power-budget & outlier tuning", () => {
  it("Isra W and Maelis W no longer grant post-dash AS buffs; Isra W dash is 1.8 tiles", () => {
    expect(KITS.isra!.W.as_buff).toBeUndefined();
    expect(KITS.isra!.W.dash_tiles).toBe(1.8);
    expect(KITS.maelis!.W.as_buff).toBeUndefined();
    expect(KITS.maelis!.W.dash_tiles).toBe(2.5);
    expect(KITS.maelis!.W.shield).toBeDefined();
  });

  it("Ostra W shield and Calder W cooldown/smoke match Phase 3 tuning", () => {
    expect(KITS.ostra!.W.shield?.base).toBe(85);
    expect(KITS.ostra!.W.shield?.max_hp).toBe(0.03);
    expect(KITS.ostra!.R.outside_circle_dr?.pct).toBe(0.15);
    expect(KITS.calder!.W.CD_s).toBe(15);
    expect(KITS.calder!.W.smoke?.duration_s).toBe(3);
  });
});
