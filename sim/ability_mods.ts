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
  if (skill !== "R" && m.qw_amp) {
    const k = 1 + m.qw_amp;
    if (out.radius != null) out.radius *= k;
    else if (out.shape.startsWith("circle_")) out.range *= k;
    if (out.cc) out.cc = out.cc.map((c) => (c.kind === "slow" ? c : { ...c, duration_s: c.duration_s * k }));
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

export function abilityFor(u: UnitState, skill: Skill): AbilityDef {
  const kit = KITS[u.champ];
  if (!kit) throw new Error(`no kit for ${u.champ}`);
  const stolen = skill === "R" ? u.stolen_r?.champ : undefined;
  const base = stolen ? (KITS[stolen]?.R ?? kit.R) : kit[skill];
  const m = u.card?.abil;
  if (!m) return base;
  // Memoized per unit: called every tick; recomputed only when the kit object, mod values or the base values they read change.
  // The key also carries the base values the mods read: withKitPatch mutates ability objects in place and restores them.
  const d = base.damage === "none" ? undefined : base.damage;
  const key = `${stolen ?? ""}|${m.qw_amp ?? 0}|${m.ability_dmg ?? 0}|${m.r_cd ?? 0}|${m.r_stun ?? 0}|${base.CD_s}|${base.radius}|${base.range}|${d?.base}|${d?.pow}|${base.school}|${base.cc?.map((c) => c.duration_s).join(",")}`;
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
