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
// Measured on the full engine, career config (600 games across gaps 0/4/8/16, 2026-12-22, test/rating-fit.mjs):
// per-role/class per-minute means + team shares so every role and champion class (e.g. Support/Tank vs
// Support/Enchanter) is benchmarked against its own kit. `scale` is the calibrated rating output scale.
export const CLASS_MEANS: Record<string, ClassMean> = {
  "Carry/Marksman": { k: 2.515, d: 0.844, a: 3.471, dmg: 3226.8, taken: 1334.3, heal: 0, obj: 9.4, anc: 0, sd: 0.0, share: 0.272, tshare: 0.113, kp: 0.816, scale: 1.655 },
  "Jungle/Assassin": { k: 1.812, d: 2.681, a: 2.174, dmg: 2831.4, taken: 3324.5, heal: 0, obj: 9.1, anc: 0, sd: 0.0, share: 0.24, tshare: 0.278, kp: 0.566, scale: 1.562 },
  "Jungle/Fighter": { k: 1.104, d: 2.397, a: 2.437, dmg: 2070.8, taken: 3567.4, heal: 1.1, obj: 11.5, anc: 0, sd: 0.0, share: 0.178, tshare: 0.299, kp: 0.504, scale: 1.603 },
  "Jungle/Mage": { k: 1.177, d: 1.401, a: 4.245, dmg: 2394.9, taken: 2028.2, heal: 11.1, obj: 13.3, anc: 0, sd: 0.0, share: 0.199, tshare: 0.181, kp: 0.729, scale: 1.519 },
  "Jungle/Tank": { k: 0.915, d: 1.871, a: 2.876, dmg: 1773.9, taken: 3723.6, heal: 119.1, obj: 15.2, anc: 0, sd: 0.0, share: 0.153, tshare: 0.317, kp: 0.52, scale: 1.772 },
  "Mid/Assassin": { k: 1.46, d: 2.111, a: 2.309, dmg: 2467.1, taken: 2868.8, heal: 0, obj: 13.5, anc: 0.01, sd: 0.0, share: 0.215, tshare: 0.233, kp: 0.549, scale: 1.518 },
  "Mid/Mage": { k: 1.531, d: 0.938, a: 4.238, dmg: 2804.8, taken: 1588.3, heal: 59.4, obj: 14, anc: 0, sd: 0.0, share: 0.23, tshare: 0.138, kp: 0.763, scale: 1.366 },
  "Support/Enchanter": { k: 1.36, d: 1.095, a: 4.266, dmg: 1893.5, taken: 1744.7, heal: 1009.7, obj: 10, anc: 0, sd: 0.0, share: 0.155, tshare: 0.153, kp: 0.731, scale: 1.842 },
  "Support/Mage": { k: 1.425, d: 1.136, a: 3.805, dmg: 2314.4, taken: 1844.2, heal: 252.8, obj: 11.9, anc: 0, sd: 0.0, share: 0.196, tshare: 0.15, kp: 0.722, scale: 1.609 },
  "Support/Tank": { k: 0.841, d: 1.318, a: 2.189, dmg: 1357.8, taken: 2621.7, heal: 3.5, obj: 17.6, anc: 0.12, sd: 0.0, share: 0.121, tshare: 0.22, kp: 0.45, scale: 1.57 },
  "Top/Fighter": { k: 1.028, d: 2.178, a: 2.335, dmg: 2052.3, taken: 3238.4, heal: 32.2, obj: 9.2, anc: 0, sd: 0.0, share: 0.174, tshare: 0.282, kp: 0.467, scale: 1.606 },
  "Top/Tank": { k: 0.691, d: 1.814, a: 2.881, dmg: 1657.3, taken: 3630.7, heal: 0, obj: 12, anc: 0, sd: 0.0, share: 0.142, tshare: 0.311, kp: 0.489, scale: 1.622 },
};

// Calibrated role/class rating baselines from apps/manager/test/rating-fit.mjs: transformed-facet centres/spreads,
// equal-weight combination, and per-class output scale/offset calibrated so each class is centred at 6.0
// with SD ~1.0 in the calibration corpus. Healing is active only for classes averaging >= 100 heal/min
// (Jungle/Tank, Support/Enchanter, Support/Mage); role keys are fallbacks for rare off-class picks.
export const CLASS_RATING_PROFILES: Record<string, RatingProfile> = {
  "Carry/Marksman": { facets: { combat: { center: 1.9168, spread: 0.2357 }, survival: { center: -0.5679, spread: 0.3021 }, damage_share: { center: -0.9994, spread: 0.2584 }, objective: { center: 2.2183, spread: 0.5346 } }, output_scale: 1.655, offset: -0.009 },
  "Jungle/Assassin": { facets: { combat: { center: 1.5774, spread: 0.2482 }, survival: { center: -1.2979, spread: 0.104 }, damage_share: { center: -1.1652, spread: 0.2334 }, objective: { center: 2.2716, spread: 0.2851 } }, output_scale: 1.562, offset: -0.006 },
  "Jungle/Fighter": { facets: { combat: { center: 1.4794, spread: 0.2691 }, survival: { center: -1.2182, spread: 0.0981 }, damage_share: { center: -1.5492, spread: 0.2363 }, objective: { center: 2.4946, spread: 0.2683 } }, output_scale: 1.603, offset: -0.011 },
  "Jungle/Mage": { facets: { combat: { center: 1.8279, spread: 0.2545 }, survival: { center: -0.8543, spread: 0.2127 }, damage_share: { center: -1.4048, spread: 0.2245 }, objective: { center: 2.5735, spread: 0.4401 } }, output_scale: 1.519, offset: -0.004 },
  "Jungle/Tank": { facets: { combat: { center: 1.5323, spread: 0.2646 }, survival: { center: -1.0485, spread: 0.1129 }, damage_share: { center: -1.7336, spread: 0.2367 }, objective: { center: 2.7504, spread: 0.2673 }, healing: { center: 2.6583, spread: 2.7423 } }, output_scale: 1.772, offset: 0 },
  "Mid/Assassin": { facets: { combat: { center: 1.5233, spread: 0.285 }, survival: { center: -1.1248, spread: 0.1435 }, damage_share: { center: -1.3246, spread: 0.3129 }, objective: { center: 2.6179, spread: 0.3487 } }, output_scale: 1.518, offset: -0.006 },
  "Mid/Mage": { facets: { combat: { center: 1.8733, spread: 0.284 }, survival: { center: -0.629, spread: 0.2601 }, damage_share: { center: -1.2405, spread: 0.3423 }, objective: { center: 2.6109, spread: 0.473 } }, output_scale: 1.366, offset: -0.009 },
  "Support/Enchanter": { facets: { combat: { center: 1.8579, spread: 0.2636 }, survival: { center: -0.7054, spread: 0.2678 }, damage_share: { center: -1.7185, spread: 0.2778 }, objective: { center: 2.2706, spread: 0.5357 }, healing: { center: 6.753, spread: 0.6099 } }, output_scale: 1.842, offset: -0.013 },
  "Support/Mage": { facets: { combat: { center: 1.7948, spread: 0.2666 }, survival: { center: -0.7302, spread: 0.2465 }, damage_share: { center: -1.4331, spread: 0.2677 }, objective: { center: 2.4216, spread: 0.5716 }, healing: { center: 4.9399, spread: 1.8748 } }, output_scale: 1.609, offset: -0.01 },
  "Support/Tank": { facets: { combat: { center: 1.3536, spread: 0.2911 }, survival: { center: -0.8269, spread: 0.1675 }, damage_share: { center: -2.0143, spread: 0.3017 }, objective: { center: 2.8338, spread: 0.4495 } }, output_scale: 1.57, offset: -0.009 },
  "Top/Fighter": { facets: { combat: { center: 1.437, spread: 0.2745 }, survival: { center: -1.1503, spread: 0.1093 }, damage_share: { center: -1.5786, spread: 0.2623 }, objective: { center: 2.2516, spread: 0.3896 } }, output_scale: 1.606, offset: -0.006 },
  "Top/Tank": { facets: { combat: { center: 1.4876, spread: 0.2611 }, survival: { center: -1.0281, spread: 0.1142 }, damage_share: { center: -1.8145, spread: 0.2294 }, objective: { center: 2.5088, spread: 0.3557 } }, output_scale: 1.622, offset: -0.009 },
  "Carry": { facets: { combat: { center: 1.9047, spread: 0.2485 }, survival: { center: -0.5746, spread: 0.3023 }, damage_share: { center: -1.0074, spread: 0.2656 }, objective: { center: 2.2347, spread: 0.5378 } }, output_scale: 1.665, offset: -0.012 },
  "Jungle": { facets: { combat: { center: 1.6377, spread: 0.2976 }, survival: { center: -1.0441, spread: 0.2277 }, damage_share: { center: -1.4981, spread: 0.3033 }, objective: { center: 2.5692, spread: 0.3775 } }, output_scale: 1.619, offset: -0.001 },
  "Mid": { facets: { combat: { center: 1.7615, spread: 0.3285 }, survival: { center: -0.7854, spread: 0.3233 }, damage_share: { center: -1.2744, spread: 0.339 }, objective: { center: 2.6152, spread: 0.4365 } }, output_scale: 1.414, offset: -0.01 },
  "Support": { facets: { combat: { center: 1.6811, spread: 0.3563 }, survival: { center: -0.7526, spread: 0.2431 }, damage_share: { center: -1.7595, spread: 0.3508 }, objective: { center: 2.4812, spread: 0.5724 }, healing: { center: 4.2125, spread: 3.1407 } }, output_scale: 1.693, offset: -0.004 },
  "Top": { facets: { combat: { center: 1.4668, spread: 0.2805 }, survival: { center: -1.0964, spread: 0.1519 }, damage_share: { center: -1.638, spread: 0.2831 }, objective: { center: 2.3275, spread: 0.4101 } }, output_scale: 1.662, offset: 0.002 },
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
