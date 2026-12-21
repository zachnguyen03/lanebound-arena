/**
 * Arena adapter for the shared CombatWorld contract.
 * Every spatial query delegates to Arena's existing geometry helpers, so pilot
 * kits produce identical hit lists/movement for a planned shape.
 */
import type { Constants } from "../constants.js";
import type { MatchState, UnitState } from "../types.js";
import type { AbilityDef } from "../../data/champions/kits.js";
import { abilityFor } from "../ability_mods.js";
import { clampAimToRange, unitsInCircle, unitsInCone, unitsInLine } from "../geometry.js";
import { inOwnSanctuary } from "../map.js";
import { clipPointAoE } from "../sanctuary_clip.js";
import { lineLengthUntilCurtain } from "../wave2.js";
import type { CombatSkill, CombatWorld, WorldActorPoint, WorldOffense } from "./world.js";

export class ArenaCombatWorld implements CombatWorld {
  readonly mode = "arena" as const;

  constructor(
    readonly state: MatchState,
    readonly constants: Constants,
  ) {}

  private unit(actorId: string): UnitState | null {
    return this.state.units.find((u) => u.id === actorId) ?? null;
  }

  getPosition(actorId: string): WorldActorPoint | null {
    const u = this.unit(actorId);
    return u ? { x: u.x, y: u.y, alive: u.alive, team: u.team } : null;
  }

  getOffense(actorId: string): WorldOffense | null {
    const u = this.unit(actorId);
    return u ? { atk: u.stats.atk, pow: u.stats.pow, level: u.level } : null;
  }

  getAbility(actorId: string, skill: CombatSkill): AbilityDef | null {
    const u = this.unit(actorId);
    if (!u) return null;
    return abilityFor(u, skill) ?? null;
  }

  lineLength(actorId: string, nx: number, ny: number, length: number): number {
    const u = this.unit(actorId);
    if (!u) return length;
    return lineLengthUntilCurtain(this.state, u, nx, ny, length, this.state.t);
  }

  queryLine(actorId: string, nx: number, ny: number, length: number, width: number, pierce: "all" | "first"): string[] {
    const u = this.unit(actorId);
    if (!u) return [];
    return unitsInLine(this.state.units, u, nx, ny, length, width, this.constants.BODY_RADIUS, {
      pierce,
      enemiesOnly: true,
      c: this.constants,
    }).map((x) => x.id as string);
  }

  queryCone(actorId: string, nx: number, ny: number, range: number, angleDeg: number): string[] {
    const u = this.unit(actorId);
    if (!u) return [];
    return unitsInCone(
      this.state.units,
      u,
      nx,
      ny,
      range,
      angleDeg,
      this.constants.BODY_RADIUS,
      (x) => x.team !== u.team,
      this.constants,
    ).map((x) => x.id as string);
  }

  clampAim(actorId: string, aimX: number, aimY: number, range: number): { x: number; y: number } {
    const u = this.unit(actorId);
    if (!u) return { x: aimX, y: aimY };
    return clampAimToRange(u.x, u.y, aimX, aimY, range);
  }

  resolveLand(actorId: string, x: number, y: number, _radius: number): { x: number; y: number } {
    const u = this.unit(actorId);
    if (!u) return { x, y };
    const clip = clipPointAoE(u.team, x, y, this.constants);
    return { x: clip.land_x, y: clip.land_y };
  }

  queryCircle(actorId: string, x: number, y: number, radius: number, hitAllies: boolean): string[] {
    const u = this.unit(actorId);
    if (!u) return [];
    return unitsInCircle(
      this.state.units,
      x,
      y,
      radius,
      this.constants.BODY_RADIUS,
      (target) => (hitAllies ? true : target.team !== u.team),
      this.constants,
      u.team,
    ).map((target) => target.id as string);
  }

  queryCircleAllies(actorId: string, x: number, y: number, radius: number): string[] {
    const u = this.unit(actorId);
    if (!u) return [];
    // circle_ally queries allies without sanctuary clipping (legacy collectHits).
    return unitsInCircle(
      this.state.units,
      x,
      y,
      radius,
      this.constants.BODY_RADIUS,
      (target) => target.team === u.team,
    ).map((target) => target.id as string);
  }

  canIncludePrimary(actorId: string): boolean {
    const u = this.unit(actorId);
    if (!u) return false;
    return !inOwnSanctuary(u.team, u.x, u.y, this.constants);
  }
}
