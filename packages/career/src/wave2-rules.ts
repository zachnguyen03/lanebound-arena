/**
 * Career arena wave-2 card rules (proposal v1.1 §3, Anh rulings 1 Dec 2026).
 * Pure evaluator for WHEN/THEN tests. Numbers are Common / printed values (no lab trims).
 */
import { arenaCard, roleLockAllows, WAVE2_IDS } from "./cards.js";

export type Wave2Id =
  | "cold-water"
  | "dig-in"
  | "late-bloom"
  | "clean-sheet"
  | "pit-sitter"
  | "bell-lap"
  | "first-in"
  | "blow-for-blow"
  | "shell-cracker"
  | "under-the-arc"
  | "flip-the-pit"
  | "old-grudge"
  | "bodyguards-oath"
  | "not-a-scratch"
  | "tempo"
  | "mixed-company"
  | "second-act"
  | "backs-to-the-wall"
  | "highest-rung"
  | "no-vacancy";

export interface Wave2Effect {
  kind:
    | "dmg"
    | "taken"
    | "ms"
    | "xp"
    | "cap"
    | "mark"
    | "tick_rate"
    | "next_score"
    | "taken_range"
    | "taken_slot"
    | "respawn_add";
  target: "owner" | "team" | "enemy" | "adc";
  v: number;
  dur?: number;
  r?: number;
}

export interface Wave2Spec {
  id: Wave2Id;
  effects: Wave2Effect[];
}

/** Printed Common / v1.1 THEN numbers. */
export const WAVE2_SPECS: Record<Wave2Id, Wave2Spec> = {
  "cold-water": { id: "cold-water", effects: [{ kind: "dmg", target: "enemy", v: -0.08, dur: 45 }] },
  "dig-in": { id: "dig-in", effects: [{ kind: "taken", target: "team", v: -0.07, dur: 45 }] },
  "late-bloom": {
    id: "late-bloom",
    effects: [
      { kind: "xp", target: "team", v: 30 },
      { kind: "taken", target: "team", v: -0.09, dur: 45 },
    ],
  },
  "clean-sheet": { id: "clean-sheet", effects: [{ kind: "dmg", target: "owner", v: 0.3, dur: 45 }] },
  "pit-sitter": { id: "pit-sitter", effects: [{ kind: "taken", target: "owner", v: -0.18, dur: 45 }] },
  "bell-lap": { id: "bell-lap", effects: [{ kind: "dmg", target: "team", v: 0.05, dur: 45 }] },
  "first-in": { id: "first-in", effects: [{ kind: "dmg", target: "owner", v: 0.2, dur: 45 }] },
  "blow-for-blow": { id: "blow-for-blow", effects: [{ kind: "dmg", target: "team", v: 0.06, dur: 45 }] },
  "shell-cracker": { id: "shell-cracker", effects: [{ kind: "dmg", target: "team", v: 0.2, dur: 60 }] },
  "under-the-arc": {
    id: "under-the-arc",
    effects: [{ kind: "taken_range", target: "team", v: -0.12, r: 5, dur: 45 }],
  },
  "flip-the-pit": {
    id: "flip-the-pit",
    effects: [
      { kind: "cap", target: "team", v: 1.0, dur: 45 },
      { kind: "dmg", target: "team", v: 0.07, dur: 45 },
    ],
  },
  "old-grudge": {
    id: "old-grudge",
    effects: [
      { kind: "mark", target: "enemy", v: 0.4, dur: 60 },
      { kind: "dmg", target: "team", v: 0.15, dur: 45 },
    ],
  },
  "bodyguards-oath": {
    id: "bodyguards-oath",
    effects: [
      { kind: "taken_slot", target: "adc", v: -0.4, dur: 45 },
      { kind: "taken", target: "team", v: -0.06, dur: 45 },
    ],
  },
  "not-a-scratch": { id: "not-a-scratch", effects: [{ kind: "dmg", target: "team", v: 0.15, dur: 45 }] },
  tempo: {
    id: "tempo",
    effects: [
      { kind: "dmg", target: "team", v: 0.09, dur: 45 },
      { kind: "ms", target: "team", v: 0.07, dur: 45 },
    ],
  },
  "mixed-company": {
    id: "mixed-company",
    effects: [
      { kind: "dmg", target: "team", v: 0.1, dur: 45 },
      { kind: "taken", target: "team", v: -0.08, dur: 45 },
    ],
  },
  // Exact THEN: next claim window opened within 25 s scores 2 ticks instead of 1.
  "second-act": { id: "second-act", effects: [{ kind: "next_score", target: "team", v: 1, dur: 25 }] },
  "backs-to-the-wall": {
    id: "backs-to-the-wall",
    effects: [
      { kind: "respawn_add", target: "enemy", v: 4, dur: 45 },
      { kind: "taken", target: "team", v: -0.2, dur: 45 },
    ],
  },
  "highest-rung": {
    id: "highest-rung",
    effects: [
      { kind: "dmg", target: "owner", v: 0.4, dur: 45 },
      { kind: "dmg", target: "team", v: 0.06, dur: 45 },
    ],
  },
  "no-vacancy": {
    id: "no-vacancy",
    effects: [
      { kind: "taken", target: "team", v: -0.12, dur: 60 },
      { kind: "tick_rate", target: "team", v: -0.25, dur: 60 },
    ],
  },
};

export interface MatchSnapshot {
  t: number;
  scoreUs: number;
  scoreThem: number;
  levelsUs: number[];
  levelsThem: number[];
  holderSlot: string;
  holderAlive: boolean;
  holderDied: boolean;
  holderZoneDwellS: number;
  enemyKillStreak: number;
  tfLossStreak: number;
  tfDraw: boolean;
  tfWinUs: number;
  tfWinThem: number;
  firstTfAfter?: number;
  enemyTanks: number;
  ourClasses: number;
  enemyHoldS: number;
  enemyKillsMax: number;
  markTarget?: string;
  existingMark?: string | null;
  peelSaves: number;
  hasAdc: boolean;
  creditedFirstN: boolean;
  deniedClaim: boolean;
  highestLevelTie: boolean;
}

export interface FireResult {
  fired: boolean;
  effects: Wave2Effect[];
  /** Bodyguard: ADC clause skipped when no ADC. */
  skippedAdc?: boolean;
  /** Old Grudge: replaced prior mark (never stacks). */
  replacedMark?: boolean;
  captureS?: number;
}

const CLASSES = ["Tank", "Fighter", "Assassin", "Mage", "Marksman", "Enchanter"] as const;

/** Mixed Company: any 5 of the 6 arena classes. */
export function mixedCompanyQualifies(classes: readonly string[]): boolean {
  const set = new Set(classes.filter((c) => (CLASSES as readonly string[]).includes(c)));
  return set.size >= 5;
}

export function evaluateWave2(id: Wave2Id, snap: MatchSnapshot): FireResult {
  const spec = WAVE2_SPECS[id];
  const effects = [...spec.effects];
  let fired = false;
  let skippedAdc = false;
  let replacedMark = false;
  let captureS: number | undefined;

  switch (id) {
    case "cold-water":
      fired = snap.enemyKillStreak >= 3;
      break;
    case "dig-in":
      fired = snap.tfLossStreak >= 2;
      break;
    case "late-bloom":
      fired =
        Math.abs(snap.t - 120) < 1e-6 &&
        snap.levelsUs.reduce((a, b) => a + b, 0) < snap.levelsThem.reduce((a, b) => a + b, 0);
      break;
    case "clean-sheet":
      fired = Math.abs(snap.t - 120) < 1e-6 && !snap.holderDied && roleLockAllows(arenaCard(id)?.role, snap.holderSlot);
      break;
    case "pit-sitter":
      fired = snap.holderAlive && snap.holderZoneDwellS >= 45;
      break;
    case "bell-lap":
      fired = Math.abs(snap.t - 195) < 1e-6 && Math.abs(snap.scoreUs - snap.scoreThem) <= 2;
      break;
    case "first-in":
      fired = snap.creditedFirstN;
      break;
    case "blow-for-blow":
      fired = snap.tfDraw;
      break;
    case "shell-cracker":
      fired = snap.enemyTanks >= 2 && snap.firstTfAfter != null && snap.firstTfAfter >= 60;
      break;
    case "under-the-arc":
      fired = snap.firstTfAfter != null && snap.firstTfAfter >= 60;
      break;
    case "flip-the-pit":
      fired = snap.enemyHoldS >= 30;
      if (fired) captureS = 1.5; // both capture cut and +7% dmg last 45 s
      break;
    case "old-grudge":
      fired = snap.enemyKillsMax >= 3;
      if (fired && snap.existingMark) replacedMark = true;
      break;
    case "bodyguards-oath":
      fired = snap.peelSaves >= 2;
      if (fired && !snap.hasAdc) {
        skippedAdc = true;
        return { fired, effects: effects.filter((e) => e.target !== "adc"), skippedAdc };
      }
      break;
    case "not-a-scratch":
      fired = snap.tfWinUs >= 2 && snap.tfWinThem === 0;
      break;
    case "tempo": {
      const med = (xs: number[]) => {
        const s = [...xs].sort((a, b) => a - b);
        const m = Math.floor(s.length / 2);
        return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
      };
      fired = med(snap.levelsUs) >= 5 && med(snap.levelsThem) < 5;
      break;
    }
    case "mixed-company":
      fired = snap.ourClasses >= 5 && snap.firstTfAfter != null && snap.firstTfAfter >= 90;
      break;
    case "second-act":
      fired = snap.t >= 150 && snap.scoreThem - snap.scoreUs >= 3;
      break;
    case "backs-to-the-wall":
      fired = snap.scoreThem >= 8 && snap.scoreUs <= 5;
      break;
    case "highest-rung":
      fired = Math.abs(snap.t - 90) < 1e-6 && snap.highestLevelTie;
      break;
    case "no-vacancy":
      fired = snap.deniedClaim;
      break;
  }

  return { fired, effects: fired ? effects : [], skippedAdc, replacedMark, captureS };
}

/**
 * Exact claim-window semantics live in sim arena (claim_deny / claim_award).
 * Career fake matches invent card fire randomly and do not open claim windows or apply card THEN mods —
 * that is the gap for No Vacancy WHEN and Second Act THEN in the fake Career product.
 */
export const CAREER_CLAIM_WINDOW_GAP =
  "Career fake matches do not evaluate claim_deny or double claim_award ticks; sim arena + evaluateWave2 cover the exact WHEN/THEN.";

export function assertWave2Catalog(): void {
  if (WAVE2_IDS.length !== 20) throw new Error(`expected 20 wave-2 cards, got ${WAVE2_IDS.length}`);
  for (const id of WAVE2_IDS) {
    const card = arenaCard(id);
    if (!card) throw new Error(`missing ${id}`);
    if (!card.when || !card.then || !card.toast || !card.toast720) throw new Error(`${id} missing copy`);
    if (card.cost !== (card.rarity === "Common" ? 1 : card.rarity === "Rare" ? 2 : 3)) {
      throw new Error(`${id} cost/rarity mismatch`);
    }
  }
}
