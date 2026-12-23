/**
 * MOBA champion passives. Rules over MobaState; combat calls them.
 * Every number comes from KITS. Damage, heals and shields go back to the caller
 * through PassiveFx. No multiplier or passive damage involves a structure, and a
 * camp takes none either.
 *
 * Left out: Garrow Ballast (MOBA dashes are instant, so there is no travel to
 * protect), Fenwick lit_reveals_smoke (no smoke), Saelo's 25% shield cap (MOBA
 * has none, and the one shield equals it).
 */
import { KITS, type PassiveDef } from "../../data/champions/kits.js";
import type { MobaActor, MobaCamp, MobaChampion, MobaState } from "./types.js";

// The quiet time that re-arms Saelo's shield is only written in the kit's text: "... for 8.0 s".
const REWIND_RESET_S = Number(/([\d.]+) s/.exec(KITS.saelo!.passive.reset ?? "")?.[1]);
if (!Number.isFinite(REWIND_RESET_S)) throw new Error("saelo passive reset has no number of seconds");

/** Counters and end times only, so checkpoints stay plain data. */
export type PassiveChampion = MobaChampion & { passive: Record<string, number> };

export interface PassiveFx {
  /** Before anti-heal (the caller applies healMult, as to any heal) and not skill-scaled. */
  heal(target: MobaChampion, amount: number): void;
  /** Not skill-scaled. */
  shield(target: MobaChampion, amount: number, durationS: number): void;
  /** Raw bonus of a basic attack: mitigate as usual, but do not call onAttackHit again. */
  damage(sourceId: string, targetId: string, raw: number, school: "physical" | "magic"): void;
}

type Unit = MobaActor | MobaCamp;
type Skill = "Q" | "W" | "R";
type Point = { x: number; y: number };

const mem = (c: MobaChampion): Record<string, number> => (c as PassiveChampion).passive;
const live = (c: MobaChampion, key: string, t: number): boolean => (mem(c)[key] ?? 0) > t;
const near = (a: Point, b: Point, r: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= r + 1e-9;
const isFighter = (u: Unit): boolean => u.kind === "champion" || u.kind === "minion";

/** The champion's passive, or null while it is locked or Broken. */
function passiveOf(c: MobaChampion, t: number): PassiveDef | null {
  const p = KITS[c.champ]?.passive;
  if (!p || (p.unlock === "L5" && c.level < 5)) return null;
  return p.off_under_break && live(c, "break_until", t) ? null : p;
}

/** Largest value any champion's passive offers. A maximum, so champion order cannot matter. */
function best(state: MobaState, value: (c: MobaChampion, p: PassiveDef) => number): number {
  let out = 0;
  for (const c of state.champions) {
    const p = passiveOf(c, state.t);
    if (p) out = Math.max(out, value(c, p));
  }
  return out;
}

/** Inside the Tide or salt field laid by the champion's last field cast. */
function inField(c: MobaChampion, t: number): boolean {
  const m = mem(c);
  return live(c, "field_until", t) && near(c, { x: m.field_x!, y: m.field_y! }, m.field_r!);
}

/** A target id as a number, so Rhythm can remember it. */
const idNumber = (id: string): number =>
  [...id].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0;

const rhythmOn = (m: Record<string, number>, t: number): boolean => (m.rhythm_until ?? -1) + 1e-9 >= t;

/** Damage dealt multiplier. Call for every hit that has a source, before mitigation. */
export function outgoingMult(state: MobaState, source: Unit | null, target: Unit, isSkill: boolean): number {
  if (!source || source.kind === "structure" || !isFighter(target) || !target.alive) return 1;
  const t = state.t;
  let mult = 1;
  // Kiln-Cured counts for every source.
  if (target.kind === "champion" && live(target, "kiln_until", t)) {
    mult *= 1 + best(state, (c, p) => (c.team !== target.team ? (p.kiln_amp ?? 0) : 0));
  }
  if (source.kind !== "champion") return mult;
  const p = passiveOf(source, t);
  if (!p) return mult;
  if (p.far_bonus && Math.hypot(source.x - target.x, source.y - target.y) >= p.far_tiles! - 1e-9) mult *= 1 + p.far_bonus;
  if (target.kind !== "champion") return mult;
  if (
    p.isolation_amp &&
    !state.champions.some((c) => c.alive && c.team === target.team && c.id !== target.id && near(c, target, p.isolation_r!))
  ) {
    mult *= 1 + p.isolation_amp;
  }
  if (p.links_amp && live(target, "links_until", t)) mult *= 1 + p.links_amp;
  // Taunt arrives as a stun in MOBA mode and cannot be told apart, so only roots count.
  if (p.gleaning_amp && target.statuses.some((s) => s.kind === "root" && s.until > t)) mult *= 1 + p.gleaning_amp;
  if (isSkill && p.lantern_lit_amp && live(target, "lit_until", t)) mult *= 1 + p.lantern_lit_amp;
  return mult;
}

/** Damage taken multiplier. Call next to outgoingMult; `isAttack` marks basic attacks, camp hits included (they have no source). */
export function incomingMult(state: MobaState, target: Unit, source: Unit | null, isAttack: boolean): number {
  if (target.kind !== "champion" || !target.alive || source?.kind === "structure" || (!source && !isAttack)) return 1;
  const t = state.t;
  const p = passiveOf(target, t);
  let mult = 1;
  if (isAttack && p?.straw_dr) mult *= 1 - p.straw_dr;
  if (live(target, "twofaces_until", t)) mult *= 1 - mem(target).twofaces_dr!;
  if (p && inField(target, t)) mult *= 1 - (p.undertow_tide_dr ?? p.salt_circle_dr ?? 0);
  if (live(target, "peace_until", t)) mult *= 1 - mem(target).peace_dr!;
  return (
    mult *
    (1 -
      best(state, (c, q) =>
        q.breakwater_dr && c.alive && c.team === target.team && near(c, target, q.breakwater_r!) && source && !near(source, target, q.breakwater_far!)
          ? q.breakwater_dr
          : 0,
      ))
  );
}

/** Resist after passive bonuses and shreds. Replaces combat.ts effectiveResist. */
export function passiveResist(state: MobaState, target: Unit, school: "physical" | "magic"): number {
  if (target.kind !== "champion") return 0;
  const t = state.t;
  const m = mem(target);
  let resist = school === "physical" ? target.stats.pres : target.stats.mres;
  const p = passiveOf(target, t);
  if (p?.bedrock_res && target.hp < p.bedrock_hp! * target.maxHp - 1e-9) resist += p.bedrock_res;
  if (live(target, "hedge_until", t)) resist += m.hedge_res!;
  let shred = live(target, `shred_${school}_until`, t) ? m[`shred_${school}_pct`]! : 0;
  if (school === "physical" && live(target, "rust_until", t)) shred += m.rust_stacks! * m.rust_pres!;
  return resist * (1 - shred);
}

/** Multiplier for any heal a champion receives (regen excluded). */
export function healMult(state: MobaState, target: MobaChampion): number {
  return live(target, "antiheal_until", state.t) ? 1 - mem(target).antiheal_pct! : 1;
}

/** ATK multiplier from takedowns. Call after every statsFor on a champion, and after onTakedown returns true. */
export function atkMult(champ: MobaChampion): number {
  return 1 + (passiveOf(champ, Infinity)?.trophy_atk ?? 0) * (mem(champ).trophies ?? 0);
}

/** Attack speed multiplier. Call where the next attack's cooldown is set. */
export function asMult(state: MobaState, c: MobaChampion): number {
  const m = mem(c);
  const rhythm = rhythmOn(m, state.t) ? (passiveOf(c, state.t)?.rhythm_as ?? 0) * (m.rhythm_stacks ?? 0) : 0;
  const rust = live(c, "rust_until", state.t) ? m.rust_stacks! * m.rust_as! : 0;
  return 1 + rhythm - rust;
}

/** Move speed multiplier. Call where a champion's step length is computed. */
export function msMult(state: MobaState, c: MobaChampion): number {
  return 1 + best(state, (v, p) => (p.updraft_ms && v.alive && v.team === c.team && near(v, c, p.updraft_r!) ? p.updraft_ms : 0));
}

/** Call for an enemy skill hit before shields absorb. Strips them and returns the damage multiplier. */
export function breakShields(state: MobaState, source: Unit, target: Unit): number {
  if (source.kind !== "champion" || target.kind !== "champion" || !target.alive) return 1;
  const breaker = passiveOf(source, state.t)?.skill_shield_break;
  if (!breaker) return 1;
  let stripped = 0;
  for (const s of target.statuses) {
    if (s.kind !== "shield" || s.until <= state.t) continue;
    const cut = s.value * Math.min(1, breaker.frac);
    s.value -= cut;
    stripped += cut;
  }
  return stripped > 0 ? 1 + (breaker.bonus_dmg ?? 0) : 1;
}

/**
 * Call when a cast takes effect (on landing, not at windup start), before its onSkillHit calls, so
 * a Tide already counts for its own hit. A dash must already have moved the caster. `aim` is where
 * it was aimed, `allies` the champions it heals, shields or wards.
 */
export function onCast(state: MobaState, caster: MobaChampion, skill: Skill, aim: Point, allies: readonly MobaChampion[]): void {
  const ab = KITS[caster.champ]?.[skill];
  // As in Arena, Break stops neither the armed autos (there they come from the ability) nor the
  // Tide or salt field, whose effects return when Break ends.
  const unbroken = passiveOf(caster, Infinity);
  if (!caster.alive || !unbroken || !ab) return;
  const t = state.t;
  const m = mem(caster);

  // Fold arms on any skill, Grapple-Sure on W and R.
  const charges = unbroken.fold_count ?? (skill !== "Q" ? unbroken.grapple_count : undefined);
  if (charges) {
    m.empower_left = charges;
    m.empower_until = t + (unbroken.fold_dur_s ?? unbroken.grapple_dur_s!);
  }

  // A Tide or salt field is a circle: salt where it was thrown, a Tide where Vashti ends up.
  const fieldS = ab.field_duration_s ?? ab.tide_pool?.duration_s ?? ab.wave_wake?.duration_s ?? ab.tidal_wave?.corridor_duration_s;
  if (fieldS && (unbroken.salt_circle_dr || unbroken.undertow_tide)) {
    const at = ab.field_duration_s ? aim : caster;
    // Arena takes half of a wake's or corridor's width on each side.
    const width = ab.wave_wake?.width ?? ab.tidal_wave?.width;
    m.field_x = at.x;
    m.field_y = at.y;
    m.field_r = ab.tide_pool?.radius ?? (width ? width / 2 : ab.radius!);
    m.field_until = t + fieldS;
  }

  const p = passiveOf(caster, t);
  if (!p) return;
  if (p.twofaces_dur_s && ab.swap) {
    m.twofaces_dr = p.twofaces_dr!;
    m.twofaces_until = t + p.twofaces_dur_s;
  }

  for (const ally of allies) {
    if (!ally.alive) continue;
    if (p.hedge_res && (ab.heal || ab.spellward_s !== undefined)) {
      mem(ally).hedge_res = p.hedge_res;
      mem(ally).hedge_until = t + p.hedge_dur_s!;
    }
    if (p.inner_peace_dr && ab.heal) {
      mem(ally).peace_dr = p.inner_peace_dr;
      mem(ally).peace_until = t + p.inner_peace_dur_s!;
    }
  }
}

/** Call when a champion's basic attack lands (any target, camps too), after its damage. */
export function onAttackHit(state: MobaState, source: Unit, target: Unit, fx: PassiveFx): void {
  if (source.kind !== "champion") return;
  const t = state.t;
  const p = passiveOf(source, t);
  const m = mem(source);
  if (p?.rust_max && target.kind === "champion" && target.alive) {
    const v = mem(target);
    v.rust_stacks = Math.min(p.rust_max, (live(target, "rust_until", t) ? v.rust_stacks! : 0) + 1);
    v.rust_as = p.rust_as!;
    v.rust_pres = p.rust_pres!;
    v.rust_until = t + p.rust_dur_s!;
  }
  if (!source.alive) return;
  if (p?.prism_q_cd_s && source.cds.Q > t) source.cds.Q = Math.max(t, source.cds.Q - p.prism_q_cd_s);
  if (p?.rhythm_max) {
    const key = idNumber(target.id);
    m.rhythm_stacks = m.rhythm_target === key && rhythmOn(m, t) ? Math.min(p.rhythm_max, m.rhythm_stacks! + 1) : 1;
    m.rhythm_target = key;
    m.rhythm_until = t + p.rhythm_reset_s!;
  }
  if (live(source, "empower_until", t) && m.empower_left! > 0 && isFighter(target)) {
    // Read from the kit: a charge already armed survives Break.
    const kit = KITS[source.champ]!.passive;
    const b = (kit.grapple_bonus ?? kit.fold_bonus)!;
    m.empower_left! -= 1;
    if (!target.alive) return;
    const raw = b.base + (b.atk ?? 0) * source.stats.atk + (b.pow ?? 0) * source.stats.pow + (b.target_max_hp ?? 0) * target.maxHp;
    fx.damage(source.id, target.id, raw, "physical");
  }
}

/** Call once per enemy a skill hits, after its damage and also when it did none. `dealt` is post-mitigation. */
export function onSkillHit(state: MobaState, source: Unit, target: Unit, skill: Skill, dealt: number, fx: PassiveFx): void {
  if (source.kind !== "champion" || !isFighter(target) || target.team === source.team) return;
  const t = state.t;
  const cast = KITS[source.champ]![skill].cc ?? [];
  // As in Arena, a hex marks even while Mirren is Broken: Break is checked when damage is dealt.
  if (target.kind === "champion" && target.alive && passiveOf(source, Infinity)?.kiln_amp) {
    const v = mem(target);
    for (const cc of cast) if (cc.kind === "hex") v.kiln_until = Math.max(v.kiln_until ?? 0, t + cc.duration_s);
  }
  const p = passiveOf(source, t);
  if (!p) return;
  if (p.undertow && dealt > 0 && source.alive) {
    const share = inField(source, t) ? p.undertow_tide! : p.undertow;
    fx.heal(source, dealt * share * p.combat_heal_multiplier!);
  }
  if (target.kind !== "champion" || !target.alive) return;
  const v = mem(target);
  for (const cc of cast) {
    if (p.wellfed_base !== undefined && source.alive && (cc.category === "Lock" || cc.category === "Bind")) {
      // Landing a Lock or Bind is combat by definition, so the combat multiplier always applies.
      fx.heal(source, (p.wellfed_base + p.wellfed_pct! * source.maxHp) * p.combat_heal_multiplier!);
    }
  }
  if (p.links_dur_s) v.links_until = t + p.links_dur_s;
  if (p.skill_anti_heal) {
    v.antiheal_pct = p.skill_anti_heal.pct;
    v.antiheal_until = t + p.skill_anti_heal.duration_s;
  }
  const shred = p.skill_shred;
  if (shred) {
    for (const school of shred.school === "both" ? ["physical", "magic"] : [shred.school]) {
      v[`shred_${school}_pct`] = shred.pct;
      v[`shred_${school}_until`] = t + shred.duration_s;
    }
  }
  const sever = p.skill_break;
  if (sever && (!sever.skills || sever.skills.includes(skill))) v.break_until = t + sever.duration_s;
}

/** Call after a champion loses HP, killing blows included. */
export function onDamaged(state: MobaState, target: Unit, source: Unit | null, fx: PassiveFx): void {
  if (target.kind !== "champion") return;
  const t = state.t;
  const p = passiveOf(target, t);
  if (target.alive && target.hp > 0 && p?.rewind_shield && !mem(target).rewind_used && target.hp < p.rewind_hp! * target.maxHp - 1e-9) {
    mem(target).rewind_used = 1;
    fx.shield(target, p.rewind_shield * target.maxHp, p.rewind_dur_s!);
  }
  // Arena never lights a Fenwick.
  if (source?.kind !== "champion" || source.team === target.team || source.champ === "fenwick") return;
  const litS = best(state, (c, q) =>
    q.lantern_lit_r && c.alive && c.team === target.team && near(c, target, q.lantern_lit_r) ? q.lantern_lit_dur_s! : 0,
  );
  if (litS) mem(source).lit_until = t + litS;
}

/** Call for the killer and each assister of a champion kill. True when ATK changed. */
export function onTakedown(state: MobaState, champ: MobaChampion): boolean {
  const max = passiveOf(champ, state.t)?.trophy_max;
  const have = mem(champ).trophies ?? 0;
  if (!max || have >= max) return false;
  mem(champ).trophies = have + 1;
  return true;
}

/** Call once per tick, after deaths and movement. */
export function tickPassives(state: MobaState): void {
  for (const c of state.champions) {
    const m = mem(c);
    if (!c.alive) {
      // Death clears everything but trophies.
      (c as PassiveChampion).passive = m.trophies ? { trophies: m.trophies } : {};
      continue;
    }
    const p = KITS[c.champ]?.passive;
    if (m.rewind_used && state.t - c.lastDamagedTick >= REWIND_RESET_S) m.rewind_used = 0;
    if (m.field_until && p?.salt_tether && !near(c, { x: m.field_x!, y: m.field_y! }, p.salt_tether)) m.field_until = 0;
  }
}
