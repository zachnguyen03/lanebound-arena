/**
 * Shared combat kernel primitives used by both Lanebound Arena and the MOBA
 * Exhibition. This is intentionally the first extraction layer: neutral
 * capability queries, mitigation and cast-timeline helpers that both rule
 * sets can share without importing either mode's MatchState.
 */

export type CombatActorKind = "champion" | "minion" | "structure" | "nexus";

export interface CombatCapabilities {
  kind: CombatActorKind;
  /** Can be selected by champion ability shapes (champions + lane minions). */
  targetableByAbilities: boolean;
  /** Can be selected by champion basic attacks (champions, minions, exposed structures). */
  targetableByBasicAttacks: boolean;
  /** Structures and nexus ignore control effects, displacement and marks. */
  controlImmune: boolean;
  /** True for lane minions, whose death grants XP/gold through lane rules. */
  laneMinion: boolean;
  /** True for nexus/core, whose death ends the match. */
  matchEnding: boolean;
}

const CAPABILITIES: Record<CombatActorKind, CombatCapabilities> = {
  champion: {
    kind: "champion",
    targetableByAbilities: true,
    targetableByBasicAttacks: true,
    controlImmune: false,
    laneMinion: false,
    matchEnding: false,
  },
  minion: {
    kind: "minion",
    targetableByAbilities: true,
    targetableByBasicAttacks: true,
    controlImmune: false,
    laneMinion: true,
    matchEnding: false,
  },
  structure: {
    kind: "structure",
    targetableByAbilities: false,
    targetableByBasicAttacks: true,
    controlImmune: true,
    laneMinion: false,
    matchEnding: false,
  },
  nexus: {
    kind: "nexus",
    targetableByAbilities: false,
    targetableByBasicAttacks: true,
    controlImmune: true,
    laneMinion: false,
    matchEnding: true,
  },
};

export function capabilitiesFor(kind: CombatActorKind): CombatCapabilities {
  return CAPABILITIES[kind];
}

/** Shared resistance mitigation curve: 100 / (100 + max(0, resist)). */
export function mitigation(resist: number): number {
  return 100 / (100 + Math.max(0, resist));
}

/** Shared cast timing contract for simulation events and presentation lookahead. */
export interface CastTimeline {
  castMs: number;
  /** Fraction of cast time spent in the wind-up/anticipation pose. */
  windupFraction: number;
}

export function castTimeline(castS: number): CastTimeline {
  return {
    castMs: Math.max(1, Math.round(Math.max(0, castS) * 1000)),
    windupFraction: 0.72,
  };
}
