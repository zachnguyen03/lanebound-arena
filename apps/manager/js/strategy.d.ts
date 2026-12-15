import type { Doctrine, ResolvedBlueprint, RoleDuty, StrategyRule, TeamfightBlueprint } from "@sim/strategy";
import type { Slot } from "@sim/types";

export interface DoctrineMeta {
  id: Doctrine;
  name: string;
  short: string;
  preset: "hold_the_pit" | "hunt" | "starve";
  beats: Doctrine | null;
  losesTo: Doctrine | null;
  summary: string;
  buffs: string;
  likes: string[];
}

export const DOCTRINES: Record<Doctrine, DoctrineMeta>;
export const DOCTRINE_IDS: Doctrine[];
export const SHOUTS: Record<string, { id: string; name: string; dur: number; cd: number; effect: string; tradeoff: string }>;
export const SHOUT_IDS: string[];
export const SHOUT_COOLDOWN_S: number;
export const SHOUT_MAX_USES: number;
export const ROLE_DUTIES: Array<[string, string]>;
export const SPACING_OPTIONS: Array<[string, string]>;
export const POSTURE_OPTIONS: Array<[string, string]>;
export const PATIENCE_OPTIONS: Array<[string, string]>;
export const PEEL_OPTIONS: Array<[string, string]>;
export const CONVERGENCE_OPTIONS: Array<[string, string]>;
export const SLOT_POSITION_OPTIONS: Array<[string, string]>;
export const SLOT_TARGET_OPTIONS: Array<[string, string]>;
export const SLOT_ULT_OPTIONS: Array<[string, string]>;
export const DOCTRINE_DEFAULT_BLUEPRINTS: Record<Doctrine, ResolvedBlueprint>;
export const RULE_TEMPLATES: StrategyRule[];
export const RULE_BY_ID: Record<string, StrategyRule>;

export function compFit(picks: string[], doctrine: Doctrine): number;
export function doctrineOfPlan(plan?: { doctrine?: string; preset?: string; posture?: string }): Doctrine;
export function counterState(mine: Doctrine, theirs: Doctrine): "counter" | "countered" | "neutral";
export function resolvePlanBlueprint(plan?: {
  doctrine?: string;
  preset?: string;
  posture?: string;
  duties?: Partial<Record<Slot, RoleDuty>>;
  blueprint?: TeamfightBlueprint;
}): ResolvedBlueprint;
export function defaultAiRules(doctrine: Doctrine): StrategyRule[];
