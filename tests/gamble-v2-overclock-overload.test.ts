/**
 * Gamble v2 Overclock + Overload ability mods (skill_amp, ability_dmg, r_cd, r_stun) and the Overload inert rule.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH, withKitPatch } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { KITS } from "../data/champions/kits.js";
import { abilityFor, rShapeHitsMultipleEnemies } from "../sim/ability_mods.js";
import type { CardSpec } from "../sim/cards.js";
import type { UnitState } from "../sim/types.js";

const arena = (seed: number) => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" as const },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true as const,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});
const withAbil = (champ: string, abil: NonNullable<UnitState["card"]>["abil"]) =>
  ({ champ, card: { dmg: 1, taken: 1, ms: 1, cd: 1, abil } }) as unknown as UnitState;
const patched = <T,>(f: () => T) => withKitPatch(SANDBOX_KIT_PATCH, f);
const champs = Object.keys(KITS);

describe("ability mods", () => {
  it("skill_amp scales every skill's radius, all CC/slow/buff durations, damage, heal and shield by 1.5, not CD", () => {
    let cc = 0,
      radii = 0,
      dmg = 0,
      heals = 0,
      shields = 0,
      slows = 0;
    for (const c of champs)
      for (const s of ["Q", "W", "R"] as const) {
        const base = KITS[c]![s],
          ab = abilityFor(withAbil(c, { skill_amp: 0.5 }), s);
        if (base.radius != null) {
          expect(ab.radius).toBeCloseTo(base.radius * 1.5, 9);
          radii++;
        }
        base.cc?.forEach((x, i) => {
          expect(ab.cc![i]!.duration_s).toBeCloseTo(x.duration_s * 1.5, 9);
          cc++;
        });
        if (base.damage && base.damage !== "none") {
          const d = ab.damage as typeof base.damage;
          expect(d.base).toBeCloseTo(base.damage.base * 1.5, 9);
          if (base.damage.atk != null) expect(d.atk).toBeCloseTo(base.damage.atk * 1.5, 9);
          if (base.damage.pow != null) expect(d.pow).toBeCloseTo(base.damage.pow * 1.5, 9);
          dmg++;
        }
        if (base.slow) {
          expect(ab.slow!.duration_s).toBeCloseTo(base.slow.duration_s * 1.5, 9);
          expect(ab.slow!.pct).toBe(base.slow.pct);
          slows++;
        }
        if (base.heal) {
          expect(ab.heal!.base).toBeCloseTo(base.heal.base * 1.5, 9);
          heals++;
        }
        if (base.shield) {
          expect(ab.shield!.base).toBeCloseTo(base.shield.base * 1.5, 9);
          expect(ab.shield!.duration_s).toBeCloseTo(base.shield.duration_s * 1.5, 9);
          shields++;
        }
        expect(ab.CD_s).toBe(base.CD_s);
      }
    for (const n of [cc, radii, dmg, heals, shields, slows]) expect(n).toBeGreaterThan(0);
  });
  it("ability_dmg -0.15 scales damage base and pow for Q/W/R", () => {
    for (const s of ["Q", "W", "R"] as const) {
      const base = KITS.maelis![s].damage;
      if (!base || base === "none") continue;
      const d = abilityFor(withAbil("maelis", { ability_dmg: -0.15 }), s).damage as typeof base;
      expect(d.base).toBeCloseTo(base.base * 0.85, 9);
      if (base.pow != null) expect(d.pow).toBeCloseTo(base.pow * 0.85, 9);
      expect(d.atk).toBe(base.atk);
    }
  });
  it("Overload mods: R CD and stun apply to R only, memo tracks mod changes", () => {
    const u = withAbil("maelis", { r_cd: 0.3 });
    const base = KITS.maelis!;
    expect(abilityFor(u, "R").CD_s).toBeCloseTo(base.R.CD_s * 1.3, 9);
    expect(abilityFor(u, "R")).toBe(abilityFor(u, "R"));
    expect(abilityFor(u, "Q").CD_s).toBe(base.Q.CD_s);
    u.card!.abil = { r_cd: -0.4, r_stun: 1 };
    const r = abilityFor(u, "R");
    expect(r.CD_s).toBeCloseTo(base.R.CD_s * 0.6, 9);
    expect(r.cc).toEqual([...(base.R.cc ?? []), { kind: "stun", category: "Lock", duration_s: 1, school: base.R.school ?? "magic" }]);
    u.card!.abil = undefined;
    expect(abilityFor(u, "R")).toBe(base.R);
  });
});

describe("memo vs kit_patch", () => {
  it("a clone computed inside a patch is not returned outside it (and vice versa)", () => {
    const u = withAbil("maelis", { r_cd: 0.3, ability_dmg: -0.15 });
    const inside = patched(() => abilityFor(u, "R"));
    const outside = abilityFor(u, "R");
    expect(inside.CD_s).toBeCloseTo(patched(() => KITS.maelis!.R.CD_s) * 1.3, 9);
    expect(outside.CD_s).toBeCloseTo(KITS.maelis!.R.CD_s * 1.3, 9);
    expect(outside.CD_s).not.toBe(inside.CD_s);
    expect(patched(() => abilityFor(u, "R").CD_s)).toBe(inside.CD_s);
  });
});

describe("Overload / Overclock in sim", () => {
  const BLUE = ["brannoch", "sedge", "kerrig", "huntress", "ysol"];
  const cfg = (seed: number, card: CardSpec, mid: string, side: "blue" | "red" = "blue") => {
    const a = arena(seed);
    const picks = (side === "blue" ? BLUE : a.red.picks).slice();
    picks[2] = mid;
    return { ...a, [side]: { ...a[side], picks }, cards: { blue: side === "blue" ? [card] : [], red: side === "red" ? [card] : [] } };
  };
  const overload = (trigger: CardSpec["trigger"]): CardSpec => ({
    id: "overload",
    owner: "mid",
    trigger,
    upfront: [{ stat: "r_cd", v: 0.3, target: "owner", dur: 1e9 }],
    upfront_until_fire: true,
    effects: [
      { stat: "r_cd", v: -0.4, target: "owner", dur: 1e9 },
      { stat: "r_stun", v: 1, target: "owner", dur: 1e9 },
    ],
  });
  const holder = (r: ReturnType<typeof simulate>, side = "blue") => r.state.units.find((u) => u.id === `${side}:mid`)!;

  it("Overload is inert on corvan: no upfront, never fires, no card_fail", () => {
    expect(rShapeHitsMultipleEnemies("corvan")).toBe(false);
    for (const seed of [1, 2, 3]) {
      const r = simulate(cfg(seed, overload({ on: "multi_ult", n: 1, x: 2, by: 100 }), "corvan"));
      expect(holder(r).champ).toBe("corvan");
      expect(r.events.some((e) => e.type === "card_fire" || e.type === "card_fail")).toBe(false);
      expect(holder(r).card?.abil).toBeUndefined();
    }
  });

  it("Overload upfront ×1.3 R CD while armed (eligible holder), then ×0.6 + 1 s stun after fire", () => {
    expect(rShapeHitsMultipleEnemies("maelis")).toBe(true);
    const rCd = patched(() => KITS.maelis!.R.CD_s);
    const armed = simulate(cfg(1, overload({ on: "multi_ult", n: 99, x: 2 }), "maelis"));
    expect(holder(armed).card?.abil).toEqual({ r_cd: 0.3 });
    patched(() => expect(abilityFor(holder(armed), "R").CD_s).toBeCloseTo(rCd * 1.3, 9));
    const fired = simulate(cfg(1, overload({ on: "time", t: 20 }), "maelis"));
    expect(fired.events.some((e) => e.type === "card_fire" && e.card_id === "overload")).toBe(true);
    expect(holder(fired).card?.abil).toEqual({ r_cd: -0.4, r_stun: 1 });
    patched(() => expect(abilityFor(holder(fired), "R").CD_s).toBeCloseTo(rCd * 0.6, 9));
  });

  it("Overclock end-to-end: after card_fire, holder's stun status_apply durations are x1.5", () => {
    const oc: CardSpec = {
      id: "overclock",
      owner: "mid",
      trigger: { on: "time", t: 40 },
      effects: [{ stat: "skill_amp", v: 0.5, target: "owner", dur: 1e9 }],
    };
    const r = simulate(cfg(3, oc, "tolle"));
    const fire = r.events.find((e) => e.type === "card_fire" && e.card_id === "overclock")!;
    expect(fire).toBeDefined();
    const stuns = r.events.filter((e) => e.type === "status_apply" && e.source_id === "blue:mid" && e.kind === "stun");
    const q = patched(() => KITS.tolle!.Q.cc!.find((c) => c.kind === "stun")!.duration_s);
    const before = stuns.filter((e) => e.t < fire.t),
      after = stuns.filter((e) => e.t > fire.t);
    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    expect(before.some((e) => Math.abs((e.raw_duration as number) - q) < 1e-6)).toBe(true);
    expect(after.some((e) => Math.abs((e.raw_duration as number) - q * 1.5) < 1e-6)).toBe(true);
    expect(after.some((e) => Math.abs((e.raw_duration as number) - q) < 1e-6)).toBe(false);
  });
});
