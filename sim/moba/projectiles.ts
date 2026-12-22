/**
 * Windup, flight and impact. Everything that happens in one tick is judged against the same
 * positions before any of it is applied, so neither team's shots land first.
 */
import {
  applyAbilityPayload,
  applyDamage,
  abilityForChampion,
  BODY_REACH,
  dashDestination,
  dist,
  findActor,
  findChampion,
  resolveAbility,
  structureTargetable,
  trackTarget,
  type CombatHooks,
} from "./combat.js";
import { hasLineOfSight, sightStop } from "./map/grid.js";
import { orderKey } from "./rules.js";
import { MOBA_DT, type MobaActor, type MobaProjectile, type MobaState } from "./types.js";

interface Impact {
  order: number;
  apply(): void;
}

/** How far behind the head of a line shot a unit is still hit, as a cast used to reach behind its caster. */
const TAIL = 0.4;

const canBeHit = (state: MobaState, a: MobaActor | null): a is MobaActor =>
  !!a && a.alive && (a.kind !== "structure" || (a.structureKind === "tower" || structureTargetable(state, a)));

/** `at` is where the shot ended, `targetId` the unit that stopped it. */
const end = (
  hooks: CombatHooks,
  p: MobaProjectile,
  reason: "hit" | "expired" | "wall",
  at: { x: number; y: number },
  targetId: string | null = null,
): void => hooks.emit("projectile_end", { proj_id: p.id, reason, x: at.x, y: at.y, target_id: targetId });

/** Move a homing shot; on arrival, what it does. Returns true while it is still flying. */
function fly(state: MobaState, p: MobaProjectile, hooks: CombatHooks, impacts: Impact[]): boolean {
  const target = findActor(state, p.targetId);
  // Thrown at a place (`to`), it goes there whatever its target does.
  const goal = p.to ?? (canBeHit(state, target) ? target : null);
  if (!goal) {
    end(hooks, p, "expired", p);
    return false;
  }
  const d = dist(p.x, p.y, goal.x, goal.y);
  const step = p.speed * MOBA_DT;
  if (d > 1e-9) {
    p.dx = (goal.x - p.x) / d;
    p.dy = (goal.y - p.y) / d;
  }
  if (d > step) {
    p.x += p.dx * step;
    p.y += p.dy * step;
    p.remaining = d - step;
    return true;
  }
  if (!canBeHit(state, target) || (p.to && dist(target.x, target.y, p.to.x, p.to.y) > BODY_REACH)) {
    end(hooks, p, "expired", goal);
    return false;
  }
  // Where the target is as this tick is judged.
  const at = { x: target.x, y: target.y };
  impacts.push({
    order: orderKey(state.seed, state.tick, p.sourceId),
    apply() {
      // Another hit of this tick may have killed it first.
      if (!canBeHit(state, target)) return end(hooks, p, "expired", at);
      end(hooks, p, "hit", at, target.id);
      if (p.kind !== "skill") {
        applyDamage(state, p.sourceId, target.id, p.damage, "physical", hooks, { isAttack: true, released: true });
        return;
      }
      const caster = findChampion(state, p.sourceId);
      const ab = caster && abilityForChampion(caster.champ, p.skill!);
      if (caster && ab && target.kind !== "structure") {
        applyAbilityPayload(state, caster, ab, p.skill!, [target], hooks, { primaryId: target.id, damage: p.damage });
      }
    },
  });
  return false;
}

/** Sweep a line shot over this tick's stretch of its path. Returns true while it is still flying. */
function sweep(state: MobaState, p: MobaProjectile, hooks: CombatHooks, impacts: Impact[]): boolean {
  const caster = findChampion(state, p.sourceId)!;
  const ab = abilityForChampion(p.champ!, p.skill!)!;
  const step = Math.min(p.speed * MOBA_DT, p.remaining);
  const halfWidth = Math.max(BODY_REACH, p.width / 2);
  const hits = [...state.champions, ...state.minions]
    .filter((u) => u.alive && u.team !== p.team && !p.hitIds.includes(u.id))
    .map((u) => ({ u, along: (u.x - p.x) * p.dx + (u.y - p.y) * p.dy, perp: Math.abs((u.y - p.y) * p.dx - (u.x - p.x) * p.dy) }))
    .filter((h) => h.along >= -TAIL && h.along <= step && h.perp <= halfWidth)
    // Walls stop the shot on the same grid sight uses.
    .filter((h) => hasLineOfSight(p.x, p.y, p.x + p.dx * Math.max(0, h.along), p.y + p.dy * Math.max(0, h.along)))
    .sort((a, b) => a.along - b.along || orderKey(state.seed, state.tick, a.u.id) - orderKey(state.seed, state.tick, b.u.id));
  const first = ab.pierce === "first";
  const struck = (first ? hits.slice(0, 1) : hits).map((h) => h.u);
  const tx = p.x + p.dx * step;
  const ty = p.y + p.dy * step;
  const stop = hasLineOfSight(p.x, p.y, tx, ty) ? null : sightStop(p.x, p.y, tx, ty);
  // Where the shot set off: knockback pushes away from there.
  const flown = (ab.length ?? ab.range) - p.remaining;
  const from = { x: p.x - p.dx * flown, y: p.y - p.dy * flown };
  // A pull or push moves one unit: the first the shot meets.
  const primaryId = p.hitIds.length === 0 ? (struck[0]?.id ?? null) : null;
  p.x = tx;
  p.y = ty;
  p.remaining -= step;
  p.hitIds.push(...struck.map((u) => u.id));

  const spent = first && struck.length > 0;
  const flying = !spent && !stop && p.remaining > 1e-9;
  if (struck.length > 0) {
    impacts.push({
      order: orderKey(state.seed, state.tick, p.sourceId),
      apply: () => applyAbilityPayload(state, caster, ab, p.skill!, struck, hooks, { primaryId, from, damage: p.damage }),
    });
  }
  if (spent) end(hooks, p, "hit", struck[0]!, struck[0]!.id);
  else if (!flying) end(hooks, p, stop ? "wall" : "expired", stop ?? p);
  return flying;
}

/** Once per tick, before the AI: dashes move, shots fly, due casts release and land. */
export function stepCombat(state: MobaState, hooks: CombatHooks): void {
  for (const units of [state.champions, state.minions]) {
    for (const u of units) {
      u.prevX = u.lastX ?? u.x;
      u.prevY = u.lastY ?? u.y;
      u.lastX = u.x;
      u.lastY = u.y;
    }
  }

  // Sight is judged here, before a dash moves anyone.
  for (const cast of state.pendingCasts) trackTarget(state, cast);
  const due = state.pendingCasts.filter((c) => c.landAt <= state.t + 1e-9);
  if (due.length > 0) state.pendingCasts = state.pendingCasts.filter((c) => c.landAt > state.t + 1e-9);
  // All destinations first: a dash must not aim at where another dash has just ended.
  const dashes = due.map((c) => dashDestination(state, c));
  dashes.forEach((to, i) => {
    if (!to) return;
    const caster = findChampion(state, due[i]!.sourceId)!;
    caster.x = to.x;
    caster.y = to.y;
  });

  const impacts: Impact[] = [];
  if (state.projectiles.length > 0) {
    state.projectiles = state.projectiles.filter((p) => (p.targetId === null ? sweep : fly)(state, p, hooks, impacts));
  }
  for (const cast of due) {
    impacts.push({ order: orderKey(state.seed, state.tick, cast.sourceId), apply: resolveAbility(state, cast, hooks) });
  }
  // Seeded, tick-varying: whose hit comes first decides kills and shields.
  for (const impact of impacts.sort((a, b) => a.order - b.order)) impact.apply();
}
