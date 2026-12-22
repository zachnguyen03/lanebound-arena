/**
 * MOBA Exhibition — vision wards.
 *
 * Wards are plain serialized state: placement, trinket charges, expiry and
 * destruction are deterministic tick updates with no hidden RNG. Each
 * champion carries a stealth trinket (2 charges) and a control ward charge
 * (support-oriented), recharging on fixed timers.
 */
import type { CombatHooks } from "./combat.js";
import { clampToMap, MOBA_MAP } from "./map.js";
import { isWalkable, nearestWalkable } from "./map/grid.js";
import { isWardVisibleTo, pointVisible, visionSources } from "./vision.js";
import type { MobaChampion, MobaState, MobaTeam, MobaWard, WardKind } from "./types.js";

const EPS = 1e-9;
/** Active caps per team, LoL-like (3 stealth + 1 control). */
export const WARD_CAPS: Record<WardKind, number> = { stealth: 3, control: 1 };

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function findWard(state: MobaState, id: string | null | undefined): MobaWard | null {
  if (!id) return null;
  return (state.wards ?? []).find((w) => w.id === id) ?? null;
}

/** Living wards, optionally filtered by team and kind, ordered by id. */
export function activeWards(state: MobaState, team?: MobaTeam, kind?: WardKind): MobaWard[] {
  return (state.wards ?? [])
    .filter((w) => w.alive && (team === undefined || w.team === team) && (kind === undefined || w.kind === kind))
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export interface WardHooks {
  emit(type: string, payload: Record<string, unknown>): void;
}

/**
 * Place a ward for `owner`. Returns the new ward, or null when the owner is
 * dead / out of charges. Oldest same-kind team ward is retired when at cap.
 */
export function placeWard(
  state: MobaState,
  owner: MobaChampion,
  kind: WardKind,
  hooks: WardHooks,
  at?: { x: number; y: number },
): MobaWard | null {
  if (!owner.alive) return null;
  const charges = kind === "control" ? owner.controlWardCharges : owner.wardCharges;
  if (charges <= 0) return null;
  const want = clampToMap(at?.x ?? owner.x, at?.y ?? owner.y);
  let pos = nearestWalkable(want.x, want.y);
  // Rounding a point beside a wall can push it into the wall's cell; keep the exact one then.
  if (isWalkable(round2(pos.x), round2(pos.y))) pos = { x: round2(pos.x), y: round2(pos.y) };

  // Retire the oldest ward when this team is at its active cap.
  const existing = activeWards(state, owner.team, kind);
  if (existing.length >= WARD_CAPS[kind]) {
    const oldest = existing
      .slice()
      .sort((a, b) => a.placedAt - b.placedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
    if (oldest) {
      oldest.alive = false;
      hooks.emit("ward_expired", {
        ward_id: oldest.id,
        team: oldest.team,
        kind: oldest.kind,
        x: round2(oldest.x),
        y: round2(oldest.y),
        reason: "replaced",
      });
    }
  }

  const id = `w${state.wardSeq}`;
  state.wardSeq += 1;
  const duration = kind === "control" ? state.rules.controlWardDurationS : state.rules.stealthWardDurationS;
  const ward: MobaWard = {
    id,
    team: owner.team,
    kind,
    ownerId: owner.id,
    champion: owner.champ,
    x: pos.x,
    y: pos.y,
    hp: state.rules.wardHp,
    maxHp: state.rules.wardHp,
    alive: true,
    placedAt: state.t,
    expiresAt: state.t + duration,
  };
  state.wards.push(ward);

  if (kind === "control") {
    owner.controlWardCharges -= 1;
    if (owner.controlWardCharges < 0) owner.controlWardCharges = 0;
    if (owner.controlWardRechargeAt <= state.t + EPS) {
      owner.controlWardRechargeAt = state.t + state.rules.controlWardRechargeS;
    }
  } else {
    owner.wardCharges -= 1;
    if (owner.wardCharges < 0) owner.wardCharges = 0;
    if (owner.wardRechargeAt <= state.t + EPS) owner.wardRechargeAt = state.t + state.rules.wardRechargeS;
  }
  hooks.emit("ward_placed", {
    ward_id: ward.id,
    team: ward.team,
    unit_id: owner.id,
    champion: owner.champ,
    kind,
    x: ward.x,
    y: ward.y,
    expires_at: round2(ward.expiresAt),
    charges_left: kind === "control" ? owner.controlWardCharges : owner.wardCharges,
  });
  return ward;
}

/** Recharge trinkets and expire timed wards. Called once per simulation tick. */
export function updateWards(state: MobaState, hooks: WardHooks): void {
  for (const c of state.champions) {
    if (!c.alive) continue;
    if (c.wardCharges < state.rules.wardMaxCharges && c.wardRechargeAt > 0 && state.t + EPS >= c.wardRechargeAt) {
      c.wardCharges += 1;
      c.wardRechargeAt = c.wardCharges < state.rules.wardMaxCharges ? state.t + state.rules.wardRechargeS : 0;
    }
    if (c.controlWardCharges < 1 && c.controlWardRechargeAt > 0 && state.t + EPS >= c.controlWardRechargeAt) {
      c.controlWardCharges = 1;
      c.controlWardRechargeAt = 0;
    }
  }

  for (const w of state.wards ?? []) {
    if (!w.alive) continue;
    if (state.t + EPS < w.expiresAt) continue;
    w.alive = false;
    hooks.emit("ward_expired", {
      ward_id: w.id,
      team: w.team,
      kind: w.kind,
      x: w.x,
      y: w.y,
      reason: "timeout",
    });
  }
}

/**
 * Damage a ward from a champion basic attack. Stealth wards must be visible to
 * the attacker's team first (control-ward reveal or a nearby ally).
 */
export function damageWard(
  state: MobaState,
  wardId: string,
  attackerId: string,
  amount: number,
  hooks: WardHooks,
): number {
  const ward = findWard(state, wardId);
  const attacker = state.champions.find((c) => c.id === attackerId) ?? null;
  if (!ward || !ward.alive || !attacker || !attacker.alive) return 0;
  if (ward.team === attacker.team) return 0;
  if (!isWardVisibleTo(state, attacker.team, ward)) return 0;
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const before = ward.hp;
  ward.hp = Math.max(0, ward.hp - amount);
  const dealt = before - ward.hp;
  hooks.emit("ward_damaged", {
    ward_id: ward.id,
    team: ward.team,
    attacker_id: attacker.id,
    attacker_team: attacker.team,
    damage: round2(dealt),
    hp: round2(ward.hp),
  });
  if (ward.hp <= 0) {
    ward.alive = false;
    attacker.gold += 15;
    attacker.goldEarned += 15;
    hooks.emit("ward_killed", {
      ward_id: ward.id,
      team: ward.team,
      kind: ward.kind,
      killer_id: attacker.id,
      killer_team: attacker.team,
      x: ward.x,
      y: ward.y,
      gold: 15,
    });
  }
  return dealt;
}

/** True when the point has any vision source for the team. Re-exported for renderer/tests. */
export function teamHasVisionAt(state: MobaState, team: MobaTeam, x: number, y: number): boolean {
  return pointVisible(visionSources(state, team), x, y);
}

/** Convenience for UI: the map extent used by the renderer. */
export const WARD_MAP = { width: MOBA_MAP.width, height: MOBA_MAP.height } as const;

/** Hook-compatible emit surface used by AI modules. */
export type WardEmitHooks = Pick<CombatHooks, "emit">;
