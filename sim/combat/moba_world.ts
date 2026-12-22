/**
 * MOBA adapter for the shared CombatWorld contract used by pilot kit abilities.
 * Spatial queries mirror the MOBA bridge's shape rules, while actor/ability
 * lookup stays independent of the combat executor (no circular imports).
 */
import type { AbilityDef } from "../../data/champions/kits.js";
import { KITS } from "../../data/champions/kits.js";
import type { MobaActor, MobaChampion, MobaMinion, MobaState } from "../moba/types.js";
import type { CombatSkill, CombatWorld, WorldActorPoint, WorldOffense } from "./world.js";

export class MobaCombatWorld implements CombatWorld {
  readonly mode = "moba" as const;

  constructor(readonly state: MobaState) {}

  private actor(actorId: string): MobaActor | null {
    return (
      this.state.champions.find((c) => c.id === actorId) ??
      this.state.minions.find((m) => m.id === actorId) ??
      this.state.structures.find((s) => s.id === actorId) ??
      null
    );
  }

  private caster(actorId: string): MobaChampion | null {
    return this.state.champions.find((c) => c.id === actorId) ?? null;
  }

  /** Champions plus the caster's enemy minions; minions are never ally targets. */
  private units(c: MobaChampion): Array<MobaChampion | MobaMinion> {
    return [...this.state.champions, ...this.state.minions.filter((m) => m.team !== c.team)];
  }

  getPosition(actorId: string): WorldActorPoint | null {
    const a = this.actor(actorId);
    return a ? { x: a.x, y: a.y, alive: a.alive, team: a.team } : null;
  }

  getOffense(actorId: string): WorldOffense | null {
    const c = this.caster(actorId);
    return c ? { atk: c.stats.atk, pow: c.stats.pow, level: c.level } : null;
  }

  getAbility(actorId: string, skill: CombatSkill): AbilityDef | null {
    const c = this.caster(actorId);
    if (!c) return null;
    return KITS[c.champ]?.[skill] ?? null;
  }

  lineLength(_actorId: string, _nx: number, _ny: number, length: number): number {
    return length;
  }

  queryLine(actorId: string, nx: number, ny: number, length: number, width: number, pierce: "all" | "first"): string[] {
    const c = this.caster(actorId);
    if (!c) return [];
    const halfWidth = Math.max(0.65, width / 2);
    const hits: Array<{ id: string; along: number }> = [];
    for (const e of this.units(c)) {
      if (!e.alive || e.team === c.team) continue;
      const dx = e.x - c.x;
      const dy = e.y - c.y;
      const along = dx * nx + dy * ny;
      if (along < -0.4 || along > length) continue;
      const perp = Math.abs(dx * -ny + dy * nx);
      if (perp <= halfWidth) hits.push({ id: e.id, along });
    }
    hits.sort((a, b) => a.along - b.along || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const ids = hits.map((h) => h.id);
    return pierce === "first" ? ids.slice(0, 1) : ids;
  }

  queryCone(actorId: string, nx: number, ny: number, range: number, angleDeg: number): string[] {
    const c = this.caster(actorId);
    if (!c) return [];
    const half = ((angleDeg * Math.PI) / 180) / 2;
    const ids: string[] = [];
    for (const e of this.units(c)) {
      if (!e.alive || e.team === c.team) continue;
      const dx = e.x - c.x;
      const dy = e.y - c.y;
      const d = Math.hypot(dx, dy);
      if (d > range) continue;
      if (d >= 0.6) {
        const dot = Math.max(-1, Math.min(1, (dx * nx + dy * ny) / d));
        if (Math.acos(dot) > half) continue;
      }
      ids.push(e.id);
    }
    return ids;
  }

  clampAim(actorId: string, aimX: number, aimY: number, range: number): { x: number; y: number } {
    const c = this.caster(actorId);
    if (!c) return { x: aimX, y: aimY };
    const dx = aimX - c.x;
    const dy = aimY - c.y;
    const d = Math.hypot(dx, dy);
    if (d <= range || d < 1e-9) return { x: aimX, y: aimY };
    const t = range / d;
    return { x: c.x + dx * t, y: c.y + dy * t };
  }

  resolveLand(_actorId: string, x: number, y: number, _radius: number): { x: number; y: number } {
    return { x, y };
  }

  queryCircle(actorId: string, x: number, y: number, radius: number, hitAllies: boolean): string[] {
    const c = this.caster(actorId);
    if (!c) return [];
    const ids: string[] = [];
    for (const e of this.units(c)) {
      if (!e.alive) continue;
      if (!hitAllies && e.team === c.team) continue;
      if (Math.hypot(e.x - x, e.y - y) <= radius) ids.push(e.id);
    }
    return ids;
  }

  queryCircleAllies(actorId: string, x: number, y: number, radius: number): string[] {
    const c = this.caster(actorId);
    if (!c) return [];
    const ids: string[] = [];
    for (const e of this.state.champions) {
      if (!e.alive || e.team !== c.team) continue;
      if (Math.hypot(e.x - x, e.y - y) <= radius) ids.push(e.id);
    }
    return ids;
  }

  canIncludePrimary(_actorId: string): boolean {
    // MOBA has no sanctuary rule; the primary is always eligible.
    return true;
  }
}
