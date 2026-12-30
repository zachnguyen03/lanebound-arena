// Lightweight, @sim/simulate-free match math, patch math, and rating helpers shared by fastsim-core.js, meta.js, and engine.ts.
import { CHAMPIONS } from "@data/champions/defs";
import { KITS } from "@data/champions/kits";
import { SANDBOX_KIT_PATCH, type KitPatch } from "@sim/balance";
import type { PlayerConfig } from "@sim/types";
import { rateMatchPlayer, type RatingProfile, type RatingRoleMeans } from "../../../packages/match-contract/src/rating.js";
export { DEFAULT_RATING_SHRINK_K, RATING_CENTER, shrinkRating, shrinkRatingSum } from "../../../packages/match-contract/src/rating.js";

export const SIM_ATTRS = ["aim", "reflexes", "execution", "decision", "positioning", "teamwork"] as const;
const FORM_ATTRS = new Set(["aim", "reflexes", "execution", "teamwork"]); // the day's form moves hands, not the head
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Career player as calendar.enginePlayer builds it: 1-99 attributes, prof = effective mastery (~0.6-1.2), optional morale (0-100). */
export interface EnginePlayer { id: string; name: string; champ: string; prof: number; morale?: number; [attr: string]: number | string | undefined }

export interface Line {
  pid: string; name: string; side: number; role: string; champ: string; level: number;
  k: number; d: number; a: number; obj: number; dmg: number; taken: number; heal: number; share: number; rating: number;
  /** Milestones: sprees reached (3 and 5 kill streaks), shutdowns made, seconds anchored on a point. */
  sp: number; sd: number; anc: number;
}

export interface ClassMean {
  k: number; d: number; a: number; dmg: number; taken: number; heal: number; obj: number;
  anc: number; sd: number; share: number; tshare: number; kp: number; scale: number;
}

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

// Measured on the full engine, career config with milestones (npm run manager:refit, 2026-12-03, 3,000 games at gaps 0/4/8/16 + patched):
// per-role per-minute means; obj = seconds on capture points. No game had a death without a killer.
export const ROLE_MEANS: Record<string, RatingRoleMeans & { taken: number }> = {
  Top: { k: 0.928, d: 2.008, a: 2.58, dmg: 1959.7, taken: 3283.7, heal: 29.4, obj: 10.2 },
  Jungle: { k: 1.149, d: 1.901, a: 3.151, dmg: 2198.1, taken: 3015.7, heal: 46.8, obj: 12.9 },
  Mid: { k: 1.498, d: 1.285, a: 3.605, dmg: 2670.2, taken: 1980.7, heal: 54.1, obj: 13.7 },
  Carry: { k: 2.451, d: 0.838, a: 3.405, dmg: 3178, taken: 1342.3, heal: 6, obj: 9.5 },
  Support: { k: 1.2, d: 1.193, a: 3.445, dmg: 1798.7, taken: 2061.9, heal: 550.5, obj: 12.7 },
};
// Measured on the full engine, career config (600 games across gaps 0/4/8/16 and doctrines hold_the_pit/hunt/starve/siege, 2026-12-28, test/rating-fit.mjs):
// per-role/class per-minute means + team shares so every role and champion class (e.g. Support/Tank vs
// Support/Enchanter) is benchmarked against its own kit. `scale` is the calibrated rating output scale.
export const CLASS_MEANS: Record<string, ClassMean> = {
  "Carry/Marksman": { k: 2.345, d: 1.016, a: 3.298, dmg: 3146.2, taken: 1525.8, heal: 0, obj: 8.1, anc: 0, sd: 0.0, share: 0.269, tshare: 0.129, kp: 0.778, scale: 1.53 },
  "Jungle/Assassin": { k: 2.026, d: 2.327, a: 2.37, dmg: 3160.4, taken: 2930.7, heal: 0, obj: 9.4, anc: 0.04, sd: 0.0, share: 0.254, tshare: 0.26, kp: 0.58, scale: 1.516 },
  "Jungle/Fighter": { k: 1.181, d: 1.982, a: 2.28, dmg: 2016.1, taken: 3102.1, heal: 1.3, obj: 10.8, anc: 0.02, sd: 0.0, share: 0.178, tshare: 0.261, kp: 0.499, scale: 1.839 },
  "Jungle/Mage": { k: 1.15, d: 1.371, a: 3.841, dmg: 2332.3, taken: 1987.3, heal: 12, obj: 11, anc: 0, sd: 0.0, share: 0.199, tshare: 0.176, kp: 0.692, scale: 1.545 },
  "Jungle/Tank": { k: 0.829, d: 1.542, a: 2.587, dmg: 1634.2, taken: 3277.1, heal: 122.7, obj: 13.9, anc: 0.05, sd: 0.0, share: 0.144, tshare: 0.279, kp: 0.48, scale: 1.971 },
  "Mid/Assassin": { k: 1.612, d: 1.845, a: 2.262, dmg: 2676.1, taken: 2602.9, heal: 0, obj: 11.6, anc: 0, sd: 0.0, share: 0.221, tshare: 0.222, kp: 0.524, scale: 1.519 },
  "Mid/Mage": { k: 1.462, d: 1.043, a: 3.865, dmg: 2675.8, taken: 1694.8, heal: 57.4, obj: 11, anc: 0, sd: 0.0, share: 0.226, tshare: 0.144, kp: 0.725, scale: 1.366 },
  "Support/Enchanter": { k: 1.274, d: 1.255, a: 4.187, dmg: 1900.5, taken: 1953, heal: 1011, obj: 8.4, anc: 0, sd: 0.0, share: 0.159, tshare: 0.172, kp: 0.715, scale: 1.781 },
  "Support/Mage": { k: 1.568, d: 1.255, a: 3.722, dmg: 2317, taken: 1994.7, heal: 251.6, obj: 8.6, anc: 0, sd: 0.0, share: 0.195, tshare: 0.17, kp: 0.707, scale: 1.749 },
  "Support/Tank": { k: 0.923, d: 1.417, a: 2.099, dmg: 1432.3, taken: 2758.3, heal: 2.7, obj: 12.2, anc: 0.05, sd: 0.0, share: 0.129, tshare: 0.227, kp: 0.456, scale: 1.764 },
  "Top/Fighter": { k: 1.07, d: 1.95, a: 2.365, dmg: 2075.1, taken: 3024.5, heal: 32, obj: 8, anc: 0, sd: 0.0, share: 0.173, tshare: 0.273, kp: 0.458, scale: 1.813 },
  "Top/Tank": { k: 0.685, d: 1.68, a: 2.607, dmg: 1609.4, taken: 3498.3, heal: 0, obj: 9.8, anc: 0, sd: 0.0, share: 0.147, tshare: 0.292, kp: 0.485, scale: 1.721 },
};

// Calibrated role/class rating baselines from apps/manager/test/rating-fit.mjs: transformed-facet centres/spreads,
// role-appropriate facet weights, and per-class output scale/offset calibrated so each class is centred at 6.6
// with SD ~1.1 across mixed-doctrine career games. Healing is active only for classes averaging >= 100 heal/min
// (Jungle/Tank, Support/Enchanter, Support/Mage); role keys are fallbacks for rare off-class picks.
export const CLASS_RATING_PROFILES: Record<string, RatingProfile> = {
  "Carry/Marksman": { facets: { combat: { center: 1.7728, spread: 0.3608 }, kda: { center: 1.7704, spread: 0.7702 }, survival: { center: -0.6454, spread: 0.3381 }, damage_share: { center: -1.0167, spread: 0.288 }, objective: { center: 2.0123, spread: 0.6967 } }, output_scale: 1.53, offset: -0.001, weights: { combat: 1.2, kda: 1.35, survival: 0.75, damage_share: 1.3, objective: 0.4 }, kill_weight: 1.4, assist_weight: 0.6 },
  "Jungle/Assassin": { facets: { combat: { center: 1.6082, spread: 0.3275 }, kda: { center: 0.9743, spread: 0.3243 }, survival: { center: -1.1885, spread: 0.1664 }, damage_share: { center: -1.0957, spread: 0.2658 }, objective: { center: 2.2514, spread: 0.4333 } }, output_scale: 1.516, offset: 0.001, weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.2, objective: 0.55 }, kill_weight: 1.4, assist_weight: 0.6 },
  "Jungle/Fighter": { facets: { combat: { center: 1.4229, spread: 0.3854 }, kda: { center: 0.936, spread: 0.3825 }, survival: { center: -1.0699, spread: 0.2204 }, damage_share: { center: -1.5551, spread: 0.2791 }, objective: { center: 2.363, spread: 0.4641 } }, output_scale: 1.839, offset: 0.003 },
  "Jungle/Mage": { facets: { combat: { center: 1.6139, spread: 0.3434 }, kda: { center: 1.3528, spread: 0.577 }, survival: { center: -0.8279, spread: 0.2724 }, damage_share: { center: -1.41, spread: 0.2622 }, objective: { center: 2.2734, spread: 0.7306 } }, output_scale: 1.545, offset: 0.002, weights: { combat: 1.1, kda: 1.2, survival: 0.85, damage_share: 1.15, objective: 0.7 }, kill_weight: 1.25, assist_weight: 0.75 },
  "Jungle/Tank": { facets: { combat: { center: 1.4074, spread: 0.3947 }, kda: { center: 1.0745, spread: 0.4858 }, survival: { center: -0.9063, spread: 0.2392 }, damage_share: { center: -1.8106, spread: 0.3051 }, objective: { center: 2.5836, spread: 0.5086 }, healing: { center: 2.6659, spread: 2.753 } }, output_scale: 1.971, offset: 0.003, weights: { combat: 1, kda: 0.9, survival: 1.05, damage_share: 0.75, objective: 1.1, healing: 0.8 } },
  "Mid/Assassin": { facets: { combat: { center: 1.4389, spread: 0.427 }, kda: { center: 0.9936, spread: 0.4536 }, survival: { center: -1.0204, spread: 0.2294 }, damage_share: { center: -1.2935, spread: 0.3622 }, objective: { center: 2.4455, spread: 0.4481 } }, output_scale: 1.519, offset: 0.001, weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.2, objective: 0.55 }, kill_weight: 1.4, assist_weight: 0.6 },
  "Mid/Mage": { facets: { combat: { center: 1.5994, spread: 0.4126 }, kda: { center: 1.5754, spread: 0.794 }, survival: { center: -0.666, spread: 0.3167 }, damage_share: { center: -1.2677, spread: 0.3623 }, objective: { center: 2.3458, spread: 0.5821 } }, output_scale: 1.366, offset: -0.001, weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.25, objective: 0.5 }, kill_weight: 1.4, assist_weight: 0.6 },
  "Support/Enchanter": { facets: { combat: { center: 1.8013, spread: 0.3674 }, kda: { center: 1.6484, spread: 0.7568 }, survival: { center: -0.7569, spread: 0.343 }, damage_share: { center: -1.6933, spread: 0.2825 }, objective: { center: 2.0821, spread: 0.6247 }, healing: { center: 6.7367, spread: 0.719 } }, output_scale: 1.781, offset: -0.013, weights: { combat: 1, kda: 1, survival: 0.85, damage_share: 0.6, objective: 0.9, healing: 1.35 } },
  "Support/Mage": { facets: { combat: { center: 1.7724, spread: 0.3657 }, kda: { center: 1.5645, spread: 0.6685 }, survival: { center: -0.7763, spread: 0.2776 }, damage_share: { center: -1.4402, spread: 0.2823 }, objective: { center: 2.089, spread: 0.6472 }, healing: { center: 4.9296, spread: 1.8747 } }, output_scale: 1.749, offset: 0.003 },
  "Support/Tank": { facets: { combat: { center: 1.3097, spread: 0.4013 }, kda: { center: 1.0329, spread: 0.4625 }, survival: { center: -0.8559, spread: 0.2338 }, damage_share: { center: -1.9606, spread: 0.3848 }, objective: { center: 2.3979, spread: 0.6406 } }, output_scale: 1.764, offset: -0.004, weights: { combat: 1, kda: 0.9, survival: 1.05, damage_share: 0.65, objective: 1.2 } },
  "Top/Fighter": { facets: { combat: { center: 1.4051, spread: 0.413 }, kda: { center: 0.9256, spread: 0.4243 }, survival: { center: -1.0647, spread: 0.1904 }, damage_share: { center: -1.5999, spread: 0.3438 }, objective: { center: 2.0881, spread: 0.4999 } }, output_scale: 1.813, offset: 0.004 },
  "Top/Tank": { facets: { combat: { center: 1.3821, spread: 0.4005 }, kda: { center: 0.9992, spread: 0.4491 }, survival: { center: -0.965, spread: 0.2105 }, damage_share: { center: -1.7819, spread: 0.2794 }, objective: { center: 2.2696, spread: 0.5265 } }, output_scale: 1.721, offset: 0, weights: { combat: 1, kda: 0.9, survival: 1.05, damage_share: 0.75, objective: 1.1 } },
  "Carry": { facets: { combat: { center: 1.7597, spread: 0.3703 }, kda: { center: 1.7512, spread: 0.772 }, survival: { center: -0.6502, spread: 0.337 }, damage_share: { center: -1.0273, spread: 0.2947 }, objective: { center: 2.0204, spread: 0.698 } }, output_scale: 1.521, offset: -0.001, weights: { combat: 1.2, kda: 1.35, survival: 0.75, damage_share: 1.3, objective: 0.4 }, kill_weight: 1.4, assist_weight: 0.6 },
  "Jungle": { facets: { combat: { center: 1.5618, spread: 0.3987 }, kda: { center: 1.1785, spread: 0.5401 }, survival: { center: -0.9477, spread: 0.2728 }, damage_share: { center: -1.515, spread: 0.3698 }, objective: { center: 2.3843, spread: 0.5987 } }, output_scale: 1.75, offset: 0 },
  "Mid": { facets: { combat: { center: 1.5427, spread: 0.4249 }, kda: { center: 1.384, spread: 0.754 }, survival: { center: -0.7799, spread: 0.3348 }, damage_share: { center: -1.2853, spread: 0.3683 }, objective: { center: 2.378, spread: 0.5487 } }, output_scale: 1.408, offset: -0.001, weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.25, objective: 0.5 }, kill_weight: 1.4, assist_weight: 0.6 },
  "Support": { facets: { combat: { center: 1.634, spread: 0.4408 }, kda: { center: 1.4275, spread: 0.7142 }, survival: { center: -0.7958, spread: 0.3036 }, damage_share: { center: -1.7306, spread: 0.3688 }, objective: { center: 2.1863, spread: 0.649 }, healing: { center: 4.2019, spread: 3.1447 } }, output_scale: 1.723, offset: -0.001 },
  "Top": { facets: { combat: { center: 1.413, spread: 0.4124 }, kda: { center: 0.9719, spread: 0.4603 }, survival: { center: -1.025, spread: 0.2131 }, damage_share: { center: -1.6453, spread: 0.3382 }, objective: { center: 2.1341, spread: 0.5283 } }, output_scale: 1.78, offset: 0.004 },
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

/** Rating baseline for a role + champion class, falling back to the role profile (then Mid). */
export function classRatingProfile(role: string, champ?: string): RatingProfile {
  const cls = champ ? CHAMPIONS[champ as keyof typeof CHAMPIONS]?.class : undefined;
  const hit = (cls ? CLASS_RATING_PROFILES[`${role}/${cls}`] : undefined) ?? CLASS_RATING_PROFILES[role] ?? CLASS_RATING_PROFILES.Mid;
  if (!hit) throw new Error(`rating profile missing: ${role}${cls ? `/${cls}` : ""}`);
  return hit;
}

/** 1-10 unified rating via match-contract's role/class profile, so every class can be player of the game. */
export function rate(players: Line[], winner: number, duration: number, profiles: Record<string, RatingProfile> = CLASS_RATING_PROFILES) {
  const mins = Math.max(1, duration / 60);
  const teamDmg = [0, 1].map((side) => players.filter((y) => y.side === side).reduce((n, y) => n + y.dmg, 0));
  for (const x of players) {
    const rated = rateMatchPlayer(
      {
        role: x.role,
        champion_class: CHAMPIONS[x.champ as keyof typeof CHAMPIONS]?.class,
        k: x.k,
        d: x.d,
        a: x.a,
        dmg: x.dmg,
        heal: x.heal,
        obj: x.obj,
        team_damage_total: teamDmg[x.side] ?? 1,
      },
      {
        profiles,
        duration_minutes: mins,
      },
    );
    x.share = rated.share;
    x.rating = rated.rating;
  }
  return players.filter((x) => x.side === winner).reduce((a, b) => (b.rating > a.rating ? b : a)).pid;
}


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

/** Career balance under attr_scaling (fractions of base HP, attack/power, cooldowns). Even teams, 2,400 games:
 * every champion 44-55% (Ysol 44 ... Maelis 55); was Ysol 40, Saelo 42, Huntress 58.5. Measured with the scratch balance
 * script: test/fit.mjs game(0, i) lineups, runFull with attr_scaling on. */
export const BASE_MODS: Record<string, ChampPatchMod> = {
  ysol: { hp: 0.12, atk: 0.15, cd: -0.3 }, saelo: { hp: 0.2, atk: 0.2, cd: -0.25 }, sedge: { atk: 0.05 }, kerrig: { hp: 0.08 },
  calder: { hp: 0.1 }, mirren: { hp: 0.06 }, helvar: { hp: 0.05 }, huntress: { atk: -0.16 }, isra: { atk: -0.12 },
  maelis: { atk: -0.2 }, brannoch: { hp: -0.05 }, rhedan: { hp: -0.03 }, tolle: { hp: -0.04 }, torun: { hp: -0.04 },
};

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

let _baseKitPatch: KitPatch | null = null;
const _kitPatchRefCache = new WeakMap<object, KitPatch>();
let _lastPatchKey = "";
let _lastPatchVal: KitPatch | null = null;

function buildBaseKitPatch(): KitPatch {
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
  return out;
}

/** Career patch mods layered on BASE_MODS, CLASS_DMG/CHAMP_DMG, KIT_OVERRIDES, and SANDBOX_KIT_PATCH. */
export function kitPatch(patch: Record<string, ChampPatchMod> = {}): KitPatch {
  if (!_baseKitPatch) _baseKitPatch = buildBaseKitPatch();
  const keys = patch ? Object.keys(patch) : [];
  if (keys.length === 0) return { ..._baseKitPatch };
  if (patch && typeof patch === "object") {
    const hit = _kitPatchRefCache.get(patch);
    if (hit) return { ...hit };
  }
  const key = JSON.stringify(patch);
  if (key === _lastPatchKey && _lastPatchVal) return { ..._lastPatchVal };
  const out: KitPatch = { ..._baseKitPatch };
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
  if (patch && typeof patch === "object") _kitPatchRefCache.set(patch, out);
  _lastPatchKey = key;
  _lastPatchVal = out;
  return { ...out };
}

/** Resolved effective L1 stats and Q/W/R ability definitions for a champion under a given career patch. */
export function effectiveChamp(id: string, patch: Record<string, ChampPatchMod> = {}) {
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
