// Full match engine adapter: career lineups -> a points-mode Lanebound MatchConfig -> simulate() -> the
// career's match summary. Same seed and inputs give the same summary; summary.config replays the match.
import { simulate } from "@sim/simulate";
import { SANDBOX_KIT_PATCH, type KitPatch } from "@sim/balance";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "@sim/cadence";
import { CHAMPIONS } from "@data/champions/defs";
import { KITS } from "@data/champions/kits";
import type { ArenaEffectId, MatchConfig, PlayerConfig, SideConfig, Slot, Tactics } from "@sim/types";
import type { CardSpec } from "@sim/cards";
import type { Doctrine, RoleDuty, SideStrategy, StrategyRule, TeamfightBlueprint } from "@sim/strategy";
import { compFitScore, counterRelation, doctrineToPreset } from "@sim/strategy";
import { extractFightDiagnostics } from "@sim/diagnostics";
import { RULE_BY_ID, defaultAiRules, doctrineOfPlan } from "./strategy.js";
import { rateMatchPlayer, type RatingRoleMeans } from "../../../packages/match-contract/src/rating.js";

const ROLES = ["Top", "Jungle", "Mid", "Carry", "Support"];
const SLOTS = ["top", "jungle", "mid", "adc", "support"] as const;
export const SIM_ATTRS = ["aim", "reflexes", "execution", "decision", "positioning", "teamwork"] as const;
const FORM_ATTRS = new Set(["aim", "reflexes", "execution", "teamwork"]); // the day's form moves hands, not the head
const POSTURE: Record<string, number> = { aggressive: 1, balanced: 0, defensive: -1 };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Career player as calendar.enginePlayer builds it: 1-99 attributes, prof = effective mastery (~0.6-1.2), optional morale (0-100). */
export interface EnginePlayer { id: string; name: string; champ: string; prof: number; morale?: number; [attr: string]: number | string | undefined }
export interface Plan {
  name?: string;
  preset?: Tactics["preset"];
  doctrine?: Doctrine;
  posture?: string;
  focus?: string;
  protect?: boolean;
  combo?: Tactics["combo_style"];
  duties?: Partial<Record<Slot, RoleDuty>>;
  blueprint?: TeamfightBlueprint;
  rules?: Array<string | StrategyRule>;
}
/** Loaded Tactic Cards (js/cards.js cardSpec): the sim spec plus rarity and the holder's id. */
export type TeamCard = CardSpec & { rarity?: string; pid?: string | null; passive?: true };
export interface EngineTeam { name: string; ai?: boolean; plan?: Plan; coach?: number; lineup: EnginePlayer[]; cards?: TeamCard[] }
export interface ChampPatchMod {
  // Base stats (fractional deltas, e.g. -0.08 = -8%)
  hp?: number; atk?: number; pow?: number; as?: number; pres?: number; mres?: number; ms?: number;
  // Legacy all-skills cooldown delta (negative = shorter CD / buff)
  cd?: number;
  // Per-skill cooldown deltas (negative = shorter CD / buff)
  q_cd?: number; w_cd?: number; r_cd?: number;
  // Per-skill damage deltas (scales base + atk/pow ratios)
  q_dmg?: number; w_dmg?: number; r_dmg?: number;
  // Per-skill heal / shield / CC-or-slow / DR-or-ward deltas
  q_heal?: number; w_heal?: number; r_heal?: number;
  q_shield?: number; w_shield?: number; r_shield?: number;
  q_cc?: number; w_cc?: number; r_cc?: number;
  q_dr?: number; w_dr?: number; r_dr?: number;
}
export interface Opts { stakes?: number; attr_scaling?: MatchConfig["attr_scaling"]; milestones?: MatchConfig["milestones"] | false; patch?: Record<string, ChampPatchMod>; arena?: ArenaEffectId }

/** S3 shrink arm: attr_scaling coefficients at 0.5x (chosen from the 30-gap sweep). */
export const ATTR_SCALING_HALF = {
  aim: 0.045, execution: 0.11, decision: 0.09, teamwork: 0.055, positioning: 0.09, reflexes: 0.045, teamwork_in: 0.055,
};

export function rngFrom(seed: number): () => number { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Today's form: Resilience narrows the roll, Clutch adds a bonus scaled by stakes (0-1), and morale (0-100, neutral 60) nudges formRoll by at most ±1.2% (<= 1 win-prob point). */
export const formRoll = (p: EnginePlayer, rng: () => number, stakes = 0) => {
  const mNudge = clamp(((typeof p.morale === "number" ? p.morale : 60) - 60) / 40, -1, 1) * 0.012;
  return (1 + (rng() * 2 - 1) * (0.13 - Number(p.resilience) * 0.0008)) * (1 + ((Number(p.clutch) - 50) / 400) * stakes + mNudge);
};

/** Career scale -> sim scale: a 60-rated career player is the sim's even 70. Coach adds Decision. */
export function simPlayer(p: EnginePlayer, form: number, coach = 10): PlayerConfig {
  const attrs = Object.fromEntries(SIM_ATTRS.map((k) => {
    const v = Number(p[k]) + (k === "decision" ? (coach - 10) * 0.6 : 0);
    return [k, clamp(Math.round(v * (FORM_ATTRS.has(k) ? form : 1) + 10), 1, 99)];
  })) as unknown as PlayerConfig["attrs"];
  return { name: p.name, attrs, mastery: { [p.champ]: clamp(Math.round(50 + (p.prof - 0.85) * 200), 0, 100) } };
}

/** Career game plan -> sim tactics. Team mean Aggression nudges the posture by one step at most. */
export function simTactics(plan: Plan = {}, lineup: EnginePlayer[]): Tactics {
  const agg = lineup.reduce((n, p) => n + Number(p.aggression), 0) / lineup.length;
  const focus = plan.focus && plan.focus !== "auto" ? SLOTS[ROLES.indexOf(plan.focus)] : undefined;
  const doctrine = doctrineOfPlan(plan) as Doctrine;
  return {
    preset: doctrineToPreset(doctrine),
    aggression: clamp(Math.round((POSTURE[plan.posture ?? "balanced"] ?? 0) + (agg - 60) / 20), -1, 1) as Tactics["aggression"],
    protect_the_carry: plan.protect ?? true,
    combo_style: plan.combo ?? (doctrine === "siege" ? "hold_R" : "auto"),
    focus: focus ?? "auto",
  };
}

function resolveRules(rules: Plan["rules"], doctrine: Doctrine, isAi?: boolean): StrategyRule[] {
  if (rules && rules.length > 0) {
    return rules
      .map((r) => (typeof r === "string" ? (RULE_BY_ID[r] as StrategyRule | undefined) : r))
      .filter((r): r is StrategyRule => Boolean(r));
  }
  return isAi ? (defaultAiRules(doctrine) as StrategyRule[]) : [];
}

export function simStrategy(t: EngineTeam): SideStrategy {
  const plan = t.plan ?? {};
  const tac = simTactics(plan, t.lineup);
  const doctrine = doctrineOfPlan(plan) as Doctrine;
  return {
    doctrine,
    aggression: tac.aggression,
    focus: tac.focus ?? "auto",
    protect_the_carry: tac.protect_the_carry,
    combo_style: tac.combo_style,
    duties: { ...(plan.duties ?? {}) },
    ...(plan.blueprint ? { blueprint: plan.blueprint } : {}),
    rules: resolveRules(plan.rules, doctrine, t.ai),
    ...(t.ai ? { ai_react: { rating: t.coach ?? 10 } } : {}),
  };
}

/** Career balance under attr_scaling (fractions of base HP, attack/power, cooldowns). Even teams, 2,400 games:
 * every champion 44-55% (Ysol 44 ... Maelis 55); was Ysol 40, Saelo 42, Huntress 58.5. Measured with the scratch balance
 * script: test/fit.mjs game(0, i) lineups, runFull with attr_scaling on. */
export const BASE_MODS: NonNullable<Opts["patch"]> = {
  ysol: { hp: 0.12, atk: 0.15, cd: -0.3 }, saelo: { hp: 0.2, atk: 0.2, cd: -0.25 }, sedge: { atk: 0.05 }, kerrig: { hp: 0.08 },
  calder: { hp: 0.1 }, mirren: { hp: 0.06 }, helvar: { hp: 0.05 }, huntress: { atk: -0.16 }, isra: { atk: -0.12 },
  maelis: { atk: -0.2 }, brannoch: { hp: -0.05 }, rhedan: { hp: -0.03 }, tolle: { hp: -0.04 }, torun: { hp: -0.04 },
};

/** Career patch mods layered on BASE_MODS, CLASS_DMG/CHAMP_DMG, KIT_OVERRIDES, and SANDBOX_KIT_PATCH. */
export function kitPatch(patch: Opts["patch"] = {}): KitPatch {
  const out: KitPatch = {};
  for (const [id, p] of Object.entries(SANDBOX_KIT_PATCH)) {
    out[id] = {
      ...(p.l1 ? { l1: { ...p.l1 } } : {}),
      ...(p.Q ? { Q: { ...p.Q } } : {}),
      ...(p.W ? { W: { ...p.W } } : {}),
      ...(p.R ? { R: { ...p.R } } : {}),
    };
  }
  // 1. Baseline career balance (BASE_MODS)
  for (const [id, m] of Object.entries(BASE_MODS)) {
    const def = CHAMPIONS[id], kit = KITS[id], base = out[id] ?? {};
    if (!def || !kit) continue;
    const l1 = { ...def.l1, ...base.l1 }, p: KitPatch[string] = { ...base };
    if (m.hp || m.atk) p.l1 = { ...base.l1, hp: l1.hp * (1 + (m.hp ?? 0)), atk: l1.atk * (1 + (m.atk ?? 0)), pow: l1.pow * (1 + (m.atk ?? 0)) };
    if (m.cd) for (const s of ["Q", "W", "R"] as const) p[s] = { ...base[s], CD_s: (base[s]?.CD_s ?? kit[s].CD_s) * (1 + m.cd) };
    out[id] = p;
  }
  // 2. Class & champion damage/heal tuning
  for (const [id, def] of Object.entries(CHAMPIONS)) {
    const c = CLASS_DMG[def.class] ?? {}, h = CHAMP_DMG[id] ?? {}, kit = KITS[id];
    const skill = (c.skill ?? 1) * (h.skill ?? 1), atk = (c.atk ?? 1) * (h.atk ?? 1), cd = (c.cd ?? 1) * (h.cd ?? 1), heal = (c.heal ?? 1) * (h.heal ?? 1);
    if (!kit || (skill === 1 && atk === 1 && cd === 1 && heal === 1)) continue;
    const p: KitPatch[string] = { ...out[id] };
    if (atk !== 1) p.l1 = { ...p.l1, atk: { ...def.l1, ...p.l1 }.atk * atk };
    for (const s of ["Q", "W", "R"] as const) {
      const cur = { ...kit[s], ...p[s] }, d = cur.damage;
      const dmg = d && d !== "none" && skill !== 1 ? { damage: { base: d.base * skill, ...(d.atk ? { atk: d.atk * skill } : {}), ...(d.pow ? { pow: d.pow * skill } : {}), ...(d.target_max_hp ? { target_max_hp: d.target_max_hp } : {}) } } : {};
      const hl = heal === 1 ? {} : {
        ...(cur.heal ? { heal: { base: cur.heal.base * heal, pow: cur.heal.pow * heal } } : {}),
        ...(cur.shield ? { shield: { ...cur.shield, base: cur.shield.base * heal, pow: cur.shield.pow * heal, ...(cur.shield.max_hp ? { max_hp: cur.shield.max_hp * heal } : {}) } } : {}),
        ...(cur.spellward_s ? { spellward_s: cur.spellward_s * heal } : {}),
      };
      p[s] = { ...p[s], ...dmg, ...hl, ...(cd !== 1 ? { CD_s: cur.CD_s * cd } : {}) };
    }
    out[id] = p;
  }
  // 3. Per-skill absolute overrides (e.g. Wenna)
  for (const [id, o] of Object.entries(KIT_OVERRIDES)) {
    const p: KitPatch[string] = { ...out[id], ...(o.l1 ? { l1: { ...out[id]?.l1, ...o.l1 } } : {}) };
    for (const s of ["Q", "W", "R"] as const) if (o[s]) p[s] = { ...p[s], ...o[s] };
    out[id] = p;
  }
  // 4. Dynamic career balance patch (granular l1 + per-skill levers, plus legacy hp/atk/cd)
  for (const [id, m] of Object.entries(patch ?? {})) {
    if (!m) continue;
    const def = CHAMPIONS[id], kit = KITS[id];
    if (!def || !kit) continue;
    const p: KitPatch[string] = { ...out[id] };
    const curL1 = { ...def.l1, ...p.l1 };
    const l1Over: Partial<typeof def.l1> = {};
    if (m.hp) l1Over.hp = curL1.hp * (1 + m.hp);
    if (m.atk) {
      l1Over.atk = curL1.atk * (1 + m.atk);
      // Legacy compatibility: if a legacy mod only set `atk` without explicit `pow` or per-skill levers, also scale `pow`.
      const isLegacyOnly = Object.keys(m).every(k => k === "hp" || k === "atk" || k === "cd");
      if (isLegacyOnly && !m.pow) l1Over.pow = curL1.pow * (1 + m.atk);
    }
    if (m.pow) l1Over.pow = curL1.pow * (1 + m.pow);
    if (m.as) l1Over.as = curL1.as * (1 + m.as);
    if (m.pres) l1Over.pres = curL1.pres * (1 + m.pres);
    if (m.mres) l1Over.mres = curL1.mres * (1 + m.mres);
    if (m.ms) l1Over.ms = curL1.ms * (1 + m.ms);
    if (Object.keys(l1Over).length) p.l1 = { ...p.l1, ...l1Over };

    for (const s of ["Q", "W", "R"] as const) {
      const k = s.toLowerCase() as "q" | "w" | "r";
      const cur = { ...kit[s], ...p[s] };
      const sOver: Record<string, unknown> = {};
      const cdMod = (m.cd ?? 0) + (m[`${k}_cd`] ?? 0);
      if (cdMod) sOver.CD_s = Math.max(1, cur.CD_s * (1 + cdMod));
      const dmgMod = m[`${k}_dmg`] ?? 0;
      if (dmgMod && cur.damage && cur.damage !== "none") {
        const d = cur.damage;
        const mult = 1 + dmgMod;
        sOver.damage = {
          base: d.base * mult,
          ...(d.atk ? { atk: d.atk * mult } : {}),
          ...(d.pow ? { pow: d.pow * mult } : {}),
          ...(d.target_max_hp ? { target_max_hp: d.target_max_hp * mult } : {}),
        };
      }
      const healMod = m[`${k}_heal`] ?? 0;
      if (healMod && cur.heal) {
        const mult = 1 + healMod;
        sOver.heal = { base: cur.heal.base * mult, pow: cur.heal.pow * mult };
      }
      const shieldMod = m[`${k}_shield`] ?? 0;
      if (shieldMod && cur.shield) {
        const mult = 1 + shieldMod;
        sOver.shield = {
          ...cur.shield,
          base: cur.shield.base * mult,
          pow: cur.shield.pow * mult,
          ...(cur.shield.max_hp ? { max_hp: cur.shield.max_hp * mult } : {}),
        };
      }
      const ccMod = m[`${k}_cc`] ?? 0;
      if (ccMod) {
        const mult = 1 + ccMod;
        if (cur.cc?.length) {
          sOver.cc = cur.cc.map((c, idx) => (idx === 0 ? { ...c, duration_s: Math.max(0.2, c.duration_s * mult) } : c));
        } else if (cur.slow) {
          sOver.slow = { ...cur.slow, pct: clamp(cur.slow.pct * mult, 0.08, 0.75) };
        }
      }
      const drMod = m[`${k}_dr`] ?? 0;
      if (drMod) {
        const mult = 1 + drMod;
        if (cur.self_dr) sOver.self_dr = { ...cur.self_dr, pct: clamp(cur.self_dr.pct * mult, 0.05, 0.70) };
        if (cur.ally_dr) sOver.ally_dr = { ...cur.ally_dr, pct: clamp(cur.ally_dr.pct * mult, 0.05, 0.70) };
        if (cur.spellward_s) sOver.spellward_s = Math.max(1, cur.spellward_s * mult);
      }
      if (Object.keys(sOver).length) p[s] = { ...p[s], ...sOver };
    }
    out[id] = p;
  }
  return out;
}

/** Resolved effective L1 stats and Q/W/R ability definitions for a champion under a given career patch. */
export function effectiveChamp(id: string, patch: Opts["patch"] = {}) {
  const def = CHAMPIONS[id], kit = KITS[id];
  if (!def || !kit) return null;
  const kp = kitPatch(patch)[id] ?? {};
  return {
    l1: { ...def.l1, ...kp.l1 },
    Q: { ...kit.Q, ...kp.Q },
    W: { ...kit.W, ...kp.W },
    R: { ...kit.R, ...kp.R },
  };
}

/** Manager per-skill overrides, applied last as absolute values (after the class and champion multipliers below). */
export const KIT_OVERRIDES: KitPatch = {
  // Wenna (2026-12-02): her AI casts W as soon as it is up, so a 6 s ward still covers most fights. Win 26% -> 48%.
  wenna: { W: { spellward_s: 6, shield: { base: 240, pow: 1.0, duration_s: 6 } }, R: { CD_s: 25, ally_dr: { pct: 0.3, duration_s: 6 } } },
};

/** Manager damage tuning (2026-12-02), on top of BASE_MODS: class multipliers on skill damage (base and ratios),
 * level-1 attack and cooldowns, then per-champion trims (multiplied in). `heal` scales skill heal and shield amounts
 * and Spellward duration. Targets, damage per minute to champions vs Marksman: Assassin 1.1, Mage 0.9, Fighter 0.75, Tank 0.65, Enchanter 0.65; assassin best 3 s burst on one target
 * ~2x a marksman's; Enchanter heals, shields and Spellward x2. Measured with test/dmg-fit.mjs. */
type DmgTune = { skill?: number; atk?: number; cd?: number; heal?: number };
export const CLASS_DMG: Record<string, DmgTune> = {
  Assassin: { skill: 2.25, atk: 0.95 }, Mage: { skill: 1.45 }, Fighter: { skill: 1.25, atk: 1.15 },
  Tank: { skill: 1.8, atk: 1.5 }, Enchanter: { skill: 1.8, atk: 1.4, heal: 2 },
};
export const CHAMP_DMG: Record<string, DmgTune> = {
  mott: { skill: 1.08, atk: 0.85 }, quill: { skill: 1.17, atk: 0.98 }, kerrig: { skill: 1.02, atk: 1.25 }, ysol: { skill: 0.76, atk: 0.76 }, ves: { skill: 1.05, atk: 1.05 },
  wenna: { skill: 1.51, atk: 1.51 }, corvan: { skill: 0.94, atk: 0.94 }, vashti: { skill: 0.94, atk: 0.94 }, rhedan: { skill: 1.07, atk: 1.07 },
  ivo: { skill: 1.12, atk: 1.12 }, teodric: { skill: 1.14, atk: 1.14 }, sedge: { skill: 0.95, atk: 0.95 }, mirren: { skill: 1.03, atk: 1.03 },
  calder: { skill: 1.11, atk: 1.11 }, fenwick: { skill: 1.13, atk: 1.13 }, tavi: { skill: 1.3, atk: 1.3 }, saelo: { skill: 1.41, atk: 1.41 },
  isra: { skill: 0.89, atk: 0.89 }, maelis: { skill: 0.93, atk: 0.93 }, pell: { skill: 1.08, atk: 1.08 }, tarq: { skill: 1.27, atk: 1.27 },
  brannoch: { skill: 0.76, atk: 0.76 }, garrow: { skill: 0.8, atk: 0.8 }, tolle: { skill: 1.12, atk: 1.12 }, torun: { skill: 1.25, atk: 1.25 },
  ostra: { skill: 1.27, atk: 1.27 }, hobb: { skill: 1.38, atk: 1.38 },
};

export function matchConfig(teamA: EngineTeam, teamB: EngineTeam, seed: number, opts: Opts = {}): MatchConfig {
  const rng = rngFrom(seed);
  const side = (t: EngineTeam): SideConfig => ({
    players: t.lineup.map((p) => simPlayer(p, formRoll(p, rng, opts.stakes), t.coach)),
    picks: t.lineup.map((p) => p.champ),
    tactics: simTactics(t.plan, t.lineup),
  });
  return {
    seed, blue: side(teamA), red: side(teamB), objectives: { mode: "points" }, teamfight: { ...TEAMFIGHT_R3 }, attr_scaling: opts.attr_scaling ?? ATTR_SCALING_HALF,
    ...(opts.milestones === false ? {} : { milestones: opts.milestones ?? true }),
    constants: { ...SANDBOX_CONSTANTS }, kit_patch: kitPatch(opts.patch), ai_enabled: true, draft_mode: "fixed", forced_clock_end: false,
    ...(opts.arena && opts.arena !== "sanctum" ? { arena_effect: opts.arena } : {}),
    strategy: { blue: simStrategy(teamA), red: simStrategy(teamB), live_orders: [] },
    ...(teamA.cards?.length || teamB.cards?.length ? { cards: { blue: teamA.cards ?? [], red: teamB.cards ?? [] } } : {}),
  };
}

export interface Line {
  pid: string; name: string; side: number; role: string; champ: string; level: number;
  k: number; d: number; a: number; obj: number; dmg: number; taken: number; heal: number; share: number; rating: number;
  /** Milestones: sprees reached (3 and 5 kill streaks), shutdowns made, seconds anchored on a point. */
  sp: number; sd: number; anc: number;
}
export type Ev = { t: number; type: string; side: number; [k: string]: unknown };

// Measured on the full engine, career config with milestones (npm run manager:refit, 2026-12-03, 3,000 games at gaps 0/4/8/16 + patched):
// per-role per-minute means; obj = seconds on capture points. No game had a death without a killer.
export const ROLE_MEANS: Record<string, RatingRoleMeans & { taken: number }> = {
  Top: { k: 0.871, d: 1.684, a: 2.248, dmg: 1748.6, taken: 2827.4, heal: 20.5, obj: 7.2 },
  Jungle: { k: 1.204, d: 1.886, a: 3.108, dmg: 2237, taken: 2989.7, heal: 47.1, obj: 15.5 },
  Mid: { k: 1.475, d: 1.325, a: 3.532, dmg: 2552.6, taken: 2023.2, heal: 51.4, obj: 17.5 },
  Carry: { k: 2.522, d: 1.082, a: 3.341, dmg: 3342.4, taken: 1616.6, heal: 5.7, obj: 15.3 },
  Support: { k: 1.092, d: 1.188, a: 3.034, dmg: 1701.8, taken: 2002.5, heal: 441.3, obj: 9.3 },
};
export interface ClassMean {
  k: number; d: number; a: number; dmg: number; taken: number; heal: number; obj: number;
  anc: number; sd: number; share: number; tshare: number; kp: number; scale: number;
}

// Measured on the full engine, career config with milestones (300 games at gaps 0/4/8, 2026-12-05):
// per-role/class per-minute means + team shares + variance scale so every role and champion class
// (e.g. Support/Tank vs Support/Enchanter) is judged against its own kit and has balanced spread.
export const CLASS_MEANS: Record<string, ClassMean> = {
  "Carry/Marksman":    { k: 1.701, d: 0.769, a: 3.120, dmg: 2398.9, taken: 1248.5, heal: 0.0,   obj: 13.2, anc: 0.02, sd: 0.116, share: 0.229, tshare: 0.121, kp: 0.771, scale: 1.04 },
  "Jungle/Assassin":   { k: 2.258, d: 2.173, a: 2.190, dmg: 3191.2, taken: 2483.5, heal: 0.0,   obj: 13.5, anc: 0.00, sd: 0.187, share: 0.284, tshare: 0.250, kp: 0.663, scale: 1.18 },
  "Jungle/Fighter":    { k: 1.060, d: 1.726, a: 2.401, dmg: 1848.3, taken: 2887.2, heal: 0.0,   obj: 17.6, anc: 0.00, sd: 0.066, share: 0.179, tshare: 0.271, kp: 0.567, scale: 1.21 },
  "Jungle/Mage":       { k: 1.159, d: 1.519, a: 3.153, dmg: 2257.4, taken: 2127.1, heal: 0.0,   obj: 16.5, anc: 0.02, sd: 0.072, share: 0.214, tshare: 0.208, kp: 0.683, scale: 1.02 },
  "Jungle/Tank":       { k: 0.766, d: 1.163, a: 2.625, dmg: 1529.9, taken: 2777.9, heal: 163.0, obj: 22.3, anc: 0.04, sd: 0.041, share: 0.151, tshare: 0.268, kp: 0.561, scale: 1.29 },
  "Mid/Assassin":      { k: 1.993, d: 1.877, a: 2.179, dmg: 3020.7, taken: 2480.1, heal: 0.0,   obj: 17.2, anc: 0.05, sd: 0.140, share: 0.276, tshare: 0.241, kp: 0.638, scale: 0.97 },
  "Mid/Mage":          { k: 1.232, d: 1.171, a: 3.012, dmg: 2314.2, taken: 1802.4, heal: 39.8,  obj: 14.9, anc: 0.02, sd: 0.090, share: 0.226, tshare: 0.175, kp: 0.693, scale: 1.00 },
  "Support/Enchanter": { k: 0.909, d: 1.043, a: 3.104, dmg: 1567.9, taken: 1528.3, heal: 761.0, obj: 5.6,  anc: 0.60, sd: 0.050, share: 0.153, tshare: 0.145, kp: 0.662, scale: 0.86 },
  "Support/Mage":      { k: 1.348, d: 0.921, a: 3.007, dmg: 2363.8, taken: 1587.5, heal: 294.0, obj: 6.2,  anc: 0.46, sd: 0.102, share: 0.212, tshare: 0.160, kp: 0.650, scale: 1.04 },
  "Support/Tank":      { k: 0.978, d: 1.113, a: 2.463, dmg: 1556.3, taken: 2366.3, heal: 0.0,   obj: 9.5,  anc: 0.53, sd: 0.056, share: 0.151, tshare: 0.231, kp: 0.555, scale: 1.41 },
  "Top/Fighter":       { k: 0.939, d: 1.614, a: 2.242, dmg: 1851.8, taken: 2621.7, heal: 18.9,  obj: 10.0, anc: 0.26, sd: 0.068, share: 0.176, tshare: 0.254, kp: 0.509, scale: 1.38 },
  "Top/Tank":          { k: 0.694, d: 1.191, a: 2.518, dmg: 1469.4, taken: 2781.9, heal: 0.0,   obj: 11.9, anc: 0.37, sd: 0.046, share: 0.143, tshare: 0.269, kp: 0.522, scale: 1.55 },
};

const DMG_SUM = Object.values(ROLE_MEANS).reduce((n, m) => n + m.dmg, 0);
const TAKEN_SUM = Object.values(ROLE_MEANS).reduce((n, m) => n + m.taken, 0);

/** Baseline stats for a player's role + champion class, falling back to ROLE_MEANS for off-class flex picks. */
export function classMeans(role: string, champ?: string): ClassMean {
  const cls = champ ? CHAMPIONS[champ as keyof typeof CHAMPIONS]?.class : undefined;
  const hit = cls ? CLASS_MEANS[`${role}/${cls}`] : undefined;
  if (hit) return hit;
  const m = ROLE_MEANS[role] ?? ROLE_MEANS.Mid!;
  return { ...m, anc: 0.1, sd: 0.08, share: m.dmg / DMG_SUM, tshare: m.taken / TAKEN_SUM, kp: 0.62, scale: 1.1 };
}

/** Centres each role's mean rating on 6 (re-centred after the milestones refit, 2026-12-03; check with test/fit.mjs run 0 ... ratings by slot). */
const ROLE_ADJ: Record<string, number> = { Top: 0, Jungle: 0.01, Mid: 0.04, Carry: -0.01, Support: -0.02 };

/** 1-10 unified rating via match-contract's rateMatchPlayer against ROLE_MEANS, so every role can be player of the game. */
export function rate(players: Line[], winner: number, duration: number) {
  const mins = Math.max(1, duration / 60);
  for (const x of players) {
    const team = players.filter((y) => y.side === x.side).reduce((n, y) => n + y.dmg, 0);
    const rated = rateMatchPlayer(
      {
        role: x.role,
        k: x.k,
        d: x.d,
        a: x.a,
        dmg: x.dmg,
        heal: x.heal,
        obj: x.obj,
        won: x.side === winner,
        team_damage_total: team,
      },
      {
        role_means: ROLE_MEANS,
        role_adjustments: ROLE_ADJ,
        duration_minutes: mins,
      },
    );
    x.share = rated.share;
    x.rating = rated.rating;
  }
  return players.filter((x) => x.side === winner).reduce((a, b) => (b.rating > a.rating ? b : a)).pid;
}

/** Convert a completed SimulateResult into the career match summary. */
export function summarizeSim(r: ReturnType<typeof simulate>, teamA: EngineTeam, teamB: EngineTeam, config: MatchConfig) {
  const st = r.state;
  const idx = (uid: unknown) => {
    const [team, slot] = String(uid).split(":");
    const si = SLOTS.indexOf(slot as (typeof SLOTS)[number]);
    if (si < 0 || (team !== "blue" && team !== "red")) return -1; // decoys / non-roster
    return (team === "red" ? 5 : 0) + si;
  };
  const sideOf = (team: unknown) => (team === "red" ? 1 : 0);
  const players: Line[] = [teamA, teamB].flatMap((t, side) => t.lineup.map((p, i) => ({
    pid: p.id, name: p.name, side, role: ROLES[i]!, champ: p.champ, level: st.units[side * 5 + i]?.level ?? 1,
    k: 0, d: 0, a: 0, obj: Math.round(r.player_stats?.[side * 5 + i]?.zone_seconds ?? 0), dmg: 0, taken: 0, heal: 0, share: 0, rating: 0, sp: 0, sd: 0, anc: 0,
  })));
  const sweeps = [0, 0], anchored: Record<string, number> = {};
  const kills = [0, 0], caps = [0, 0], split = [{ kills: 0, obj: 0 }, { kills: 0, obj: 0 }], score = [0, 0];
  const events: Ev[] = [], timeline = [{ t: 0, s: [0, 0] }], streak = Array(10).fill(0), dead = Array(10).fill(false);
  const point = (side: number, part: "kills" | "obj", t: number) => { split[side]![part]++; score[side]!++; timeline.push({ t, s: [...score] }); };
  for (const e of r.events) {
    const t = Math.round(e.t * 10) / 10;
    switch (e.type) {
      case "hit": {
        const dm = Number(e.mitigated) || 0;
        const si = idx(e.source_id), ti = idx(e.target_id);
        if (si >= 0) players[si]!.dmg += dm;
        if (ti >= 0) players[ti]!.taken += dm;
        break;
      }
      case "heal": {
        const si = idx(e.source_id);
        if (si >= 0) players[si]!.heal += Number(e.applied) || 0;
        break;
      }
      case "respawn": {
        const i = idx(e.unit_id);
        if (i >= 0) dead[i] = false;
        break;
      }
      case "death": {
        const v = idx(e.unit_id);
        if (v < 0) break; // decoy / non-roster
        const vs = v < 5 ? 0 : 1;
        players[v]!.d++; dead[v] = true;
        if (!e.killer_id) { events.push({ t, type: "death", side: vs, v: players[v]!.pid }); streak[v] = 0; break; }
        const k = idx(e.killer_id), side = 1 - vs, as = ((e.assists as string[]) ?? []).map(idx).filter((i) => i >= 0 && i !== k);
        if (k >= 0) players[k]!.k++;
        for (const i of as) players[i]!.a++;
        if (k >= 0) {
          events.push({ t, type: "kill", side, k: players[k]!.pid, v: players[v]!.pid, a: as.map((i) => players[i]!.pid), kc: players[k]!.champ, vc: players[v]!.champ,
            fb: kills[0]! + kills[1]! === 0, shutdown: streak[v] >= 3, streak: ++streak[k] });
          kills[side]!++;
        }
        streak[v] = 0;
        if (dead.slice(vs * 5, vs * 5 + 5).every(Boolean)) events.push({ t, type: "ace", side });
        break;
      }
      case "takedown_score": point(sideOf(e.team), "kills", t); break;
      case "zone_tick": point(sideOf(e.team), "obj", t); events.push({ t, type: "majority", side: sideOf(e.team) }); break;
      case "claim_award": point(sideOf(e.team), "obj", t); events.push({ t, type: "claim", side: sideOf(e.team) }); break;
      case "point_capture": caps[sideOf(e.team)]!++; events.push({ t, type: "capture", side: sideOf(e.team), point: e.point }); break;
      case "spree": {
        const i = idx(e.unit_id);
        if (i >= 0) players[i]!.sp++;
        break;
      }
      case "shutdown": {
        const k = idx(e.killer_id);
        if (k >= 0) players[k]!.sd++;
        point(sideOf(String(e.killer_id).split(":")[0]), "kills", t);
        break;
      }
      case "sweep": sweeps[sideOf(e.team)]!++; point(sideOf(e.team), "obj", t); events.push({ t, type: "sweep", side: sideOf(e.team) }); break;
      case "anchor_start": anchored[String(e.unit_id)] = e.t; break;
      case "anchor_end": {
        const i = idx(e.unit_id);
        if (i >= 0) players[i]!.anc += e.t - (anchored[String(e.unit_id)] ?? e.t);
        delete anchored[String(e.unit_id)];
        break;
      }
      case "card_fire": {
        const side = sideOf(e.team);
        const oi = idx(e.owner);
        if (oi >= 0) {
          events.push({
            t, type: "card", side, id: e.card_id, pid: players[oi]!.pid,
            ...(e.score ? { score: e.score } : {}),
            ...(e.enemy_score ? { enemy_score: e.enemy_score } : {}),
          });
        }
        for (let i = 0; i < Number(e.score ?? 0); i++) point(side, "obj", t);
        for (let i = 0; i < Number(e.enemy_score ?? 0); i++) point(1 - side, "obj", t);
        break;
      }
      case "card_fail": {
        const oi = idx(e.owner);
        if (oi >= 0) events.push({
          t, type: "card_fail", side: sideOf(e.team), id: e.card_id, pid: players[oi]!.pid,
          ...(e.enemy_score ? { enemy_score: e.enemy_score } : {}),
        });
        for (let i = 0; i < Number(e.enemy_score ?? 0); i++) point(1 - sideOf(e.team), "obj", t);
        break;
      }
      case "strategy_shift": {
        events.push({ t, type: "strategy_shift", side: sideOf(e.team), source: e.source, doctrine: e.doctrine, label: e.label ?? null });
        break;
      }
      case "strategy_shout": {
        events.push({ t, type: "strategy_shout", side: sideOf(e.team), shout: e.shout, focus: e.focus ?? null });
        break;
      }
    }
  }
  for (const [u, t0] of Object.entries(anchored)) {
    const i = idx(u);
    if (i >= 0) players[i]!.anc += st.t - t0;
  }
  for (const x of players) for (const f of ["dmg", "taken", "heal", "anc"] as const) x[f] = Math.round(x[f]);
  const winner = st.winner === "red" ? 1 : st.winner === "blue" ? 0 : st.score_red > st.score_blue ? 1 : 0;
  const duration = Math.round(st.t * 10) / 10, mvp = rate(players, winner, duration);
  const at60 = timeline.filter((x) => x.t <= 60).at(-1)!.s;
  const strat = config.strategy ? {
    start: [config.strategy.blue.doctrine, config.strategy.red.doctrine] as [Doctrine, Doctrine],
    end: [st.strategy?.sides.blue.doctrine ?? config.strategy.blue.doctrine, st.strategy?.sides.red.doctrine ?? config.strategy.red.doctrine] as [Doctrine, Doctrine],
    compFit: [compFitScore(config.blue.picks, st.strategy?.sides.blue.doctrine ?? config.strategy.blue.doctrine), compFitScore(config.red.picks, st.strategy?.sides.red.doctrine ?? config.strategy.red.doctrine)] as [number, number],
    counterStart: counterRelation(config.strategy.blue.doctrine, config.strategy.red.doctrine),
    counterEnd: counterRelation(st.strategy?.sides.blue.doctrine ?? config.strategy.blue.doctrine, st.strategy?.sides.red.doctrine ?? config.strategy.red.doctrine),
    shifts: events.filter((e) => e.type === "strategy_shift").length,
    shouts: events.filter((e) => e.type === "strategy_shout").length,
  } : null;
  const diag = extractFightDiagnostics(r.events, config);
  return {
    winner, duration, score: [st.score_blue, st.score_red], split, caps, kills, fbSide: events.find((e) => e.type === "kill")?.side ?? -1,
    endReason: st.end_reason === "first_to_10" ? "score" : st.end_reason ?? "", players, mvp, sd60: at60[0]! - at60[1]!, timeline, events, config, sweeps, strategy: strat,
    diagnostics: [diag.blue, diag.red] as [typeof diag.blue, typeof diag.red],
  };
}

/** Run one game on the Lanebound sim and convert it to the career summary. Blue = teamA = side 0. */
export function runFull(teamA: EngineTeam, teamB: EngineTeam, seed: number, opts: Opts = {}) {
  const config = matchConfig(teamA, teamB, seed, opts);
  return summarizeSim(simulate(config), teamA, teamB, config);
}

/** Re-simulate an existing MatchConfig (e.g. after live coaching orders) and rebuild the summary. */
export function resummarizeConfig(config: MatchConfig, teamA: EngineTeam, teamB: EngineTeam) {
  return summarizeSim(simulate(config), teamA, teamB, config);
}
