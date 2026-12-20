/**
 * Single choke point for a unit's effective ability. Card modifiers (later) apply here.
 * Reads KITS at call time so withKitPatch (kit_patch) is honoured.
 */
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import type { UnitState } from "./types.js";

type Skill = "Q" | "W" | "R";
const memo = new WeakMap<UnitState, Partial<Record<Skill, { base: AbilityDef; key: string; out: AbilityDef }>>>();

function modded(ab: AbilityDef, skill: Skill, m: NonNullable<NonNullable<UnitState["card"]>["abil"]>): AbilityDef {
  const out: AbilityDef = { ...ab };
  if (m.skill_amp) {
    // Overclock payoff: every number of every skill ×(1+skill_amp) — area, all CC/slow/buff durations, damage, heal, shield. Not CD.
    const k = 1 + m.skill_amp;
    const dur = <T extends { duration_s: number }>(o: T | undefined): T | undefined => (o ? { ...o, duration_s: o.duration_s * k } : o);
    if (out.radius != null) out.radius *= k;
    else if (out.shape.startsWith("circle_")) out.range *= k;
    if (out.cc) out.cc = out.cc.map((c) => ({ ...c, duration_s: c.duration_s * k }));
    if (out.damage && out.damage !== "none") {
      const d = out.damage;
      out.damage = { ...d, base: d.base * k, ...(d.atk != null ? { atk: d.atk * k } : {}), ...(d.pow != null ? { pow: d.pow * k } : {}) };
    }
    for (const f of ["slow", "enemy_slow", "self_dr", "ally_dr", "as_buff", "ally_ms_buff", "weaken"] as const) if (out[f]) (out as any)[f] = dur((out as any)[f]);
    if (out.ricochet_gallery) {
      out.ricochet_gallery = { ...out.ricochet_gallery, duration_s: out.ricochet_gallery.duration_s * k };
    }
    if (out.heal) out.heal = { ...out.heal, base: out.heal.base * k, pow: out.heal.pow * k };
    if (out.shield) out.shield = { ...out.shield, base: out.shield.base * k, pow: out.shield.pow * k, duration_s: out.shield.duration_s * k, ...(out.shield.max_hp != null ? { max_hp: out.shield.max_hp * k } : {}) };
  }
  if (m.ability_dmg && out.damage && out.damage !== "none") {
    const k = 1 + m.ability_dmg;
    out.damage = { ...out.damage, base: out.damage.base * k, ...(out.damage.pow != null ? { pow: out.damage.pow * k } : {}) };
  }
  if (skill === "R") {
    if (m.r_cd) out.CD_s *= 1 + m.r_cd;
    if (m.r_stun) out.cc = [...(out.cc ?? []), { kind: "stun", category: "Lock", duration_s: m.r_stun, school: out.school ?? "magic" }];
  }
  return out;
}

/** Dash / leap skills (Tailwind's boost applies to these). */
export function isLeapSkill(ab: AbilityDef): boolean {
  return ab.shape === "streak" || ab.shape === "self_dash" || ab.dash_to_point === true;
}

const boostMemo = new WeakMap<AbilityDef, { k: number; range: number; dash?: number; out: AbilityDef }>();
function boosted(ab: AbilityDef, k: number): AbilityDef {
  const hit = boostMemo.get(ab);
  if (hit && hit.k === k && hit.range === ab.range && hit.dash === ab.dash_tiles) return hit.out;
  const out: AbilityDef = { ...ab, range: ab.range * k, ...(ab.dash_tiles !== undefined ? { dash_tiles: ab.dash_tiles * k } : {}) };
  boostMemo.set(ab, { k, range: ab.range, dash: ab.dash_tiles, out });
  return out;
}

/** Effective ability incl. card mods and an active leap boost (Tailwind: dash / range x dist_mult). */
export function abilityFor(u: UnitState, skill: Skill): AbilityDef {
  const ab = abilityForBase(u, skill);
  const b = u.leap_boost;
  return b && isLeapSkill(ab) ? boosted(ab, b.dist_mult) : ab;
}

function abilityForBase(u: UnitState, skill: Skill): AbilityDef {
  const kit = KITS[u.champ];
  if (!kit) throw new Error(`no kit for ${u.champ}`);
  const stolen = skill === "R" ? u.stolen_r?.champ : undefined;
  const base = stolen ? (KITS[stolen]?.R ?? kit.R) : kit[skill];
  const m = u.card?.abil;
  if (!m) return base;
  // Memoized per unit: called every tick; recomputed only when the kit object, mod values or the base values they read change.
  // The key also carries the base values the mods read: withKitPatch mutates ability objects in place and restores them.
  const d = base.damage === "none" ? undefined : base.damage;
  const key = `${stolen ?? ""}|${m.skill_amp ?? 0}|${m.ability_dmg ?? 0}|${m.r_cd ?? 0}|${m.r_stun ?? 0}|${base.CD_s}|${base.radius}|${base.range}|${d?.base}|${d?.pow}|${base.school}|${base.cc?.map((c) => c.duration_s).join(",")}|${d?.atk}`;
  const slot = memo.get(u) ?? {};
  memo.set(u, slot);
  const hit = slot[skill];
  if (hit && hit.base === base && hit.key === key) return hit.out;
  const out = modded(base, skill, m);
  slot[skill] = { base, key, out };
  return out;
}

/** R shape can hit several enemies at once (excludes single-target enemy, self, ally shapes). */
export function rShapeHitsMultipleEnemies(champ: string): boolean {
  const shape = KITS[champ]?.R.shape;
  return !!shape && !["target", "self", "self_dash", "circle_ally", "ally_target"].includes(shape);
}
