import {
  canCastAbility,
  dist,
  findChampion,
  hasStatus,
  isStunned,
} from "../combat.js";
import { closestLanePoint, FOUNTAIN, lanePoint, MOBA_MAP } from "../map.js";
import { isChampionVisibleTo } from "../vision.js";
import { advanceDir, enemyOf, nextItem, statsFor, type ItemDef } from "../rules.js";
import { knownEnemies } from "./perception.js";
import { LANES, type Lane, type MobaChampion, type MobaState, type MobaTeam, type MobaTeamAi } from "../types.js";
import type { LaneDesire } from "../types.js";

export interface LaneView {
  lane: Lane;
  length: number;
  /** Outermost living own tower/nexus; null if base is open. */
  ownOuter: MobaState["structures"][number] | null;
  ownInner: MobaState["structures"][number] | null;
  enemyOuter: MobaState["structures"][number] | null;
  enemyInner: MobaState["structures"][number] | null;
  ourMinions: number;
  enemyMinions: number;
  ourFrontS: number | null;
  enemyFrontS: number | null;
  allyChampions: number;
  enemyChampions: number;
  threat: number;
  push: number;
  farm: number;
}

export interface TeamView {
  team: MobaTeam;
  t: number;
  lanes: Record<Lane, LaneView>;
  power: number;
  enemyPower: number;
  lead: number;
  enemyNexusExposed: boolean;
  ownNexusExposed: boolean;
  towersDown: number;
  towersLost: number;
}

export function structureFor(state: MobaState, team: MobaTeam, lane: Lane, tier: "outer" | "inner"): MobaState["structures"][number] | null {
  return state.structures.find((s) => s.team === team && s.lane === lane && s.tier === tier) ?? null;
}

export function nexusFor(state: MobaState, team: MobaTeam): MobaState["structures"][number] {
  const n = state.structures.find((s) => s.team === team && s.structureKind === "nexus");
  if (!n) throw new Error(`missing nexus for ${team}`);
  return n;
}

export function championLane(c: MobaChampion): { lane: Lane; s: number; dist: number } {
  return closestLanePoint(c.x, c.y);
}

export function hpRatio(c: MobaChampion): number {
  return c.maxHp <= 0 ? 0 : c.hp / c.maxHp;
}

/** Cooldown-aware combat power, used by assignment, fight checks and close-out. */
export function championPower(c: MobaChampion, t: number): number {
  if (!c.alive) return 0;
  const ehp = c.maxHp * (1 + (c.stats.pres + c.stats.mres) / 180);
  const dps = c.stats.atk * (1 + c.stats.as * 0.75) + c.stats.pow * 0.9;
  let cd = 1;
  if (canCastAbility(c, "Q", t)) cd += 0.12;
  if (canCastAbility(c, "W", t)) cd += 0.12;
  if (canCastAbility(c, "R", t)) cd += 0.18;
  const cc = c.statuses.some((s) => (s.kind === "stun" || s.kind === "root" || s.kind === "silence") && s.until > t) ? 0.8 : 1;
  return (ehp * hpRatio(c) * 0.62 + dps * 4.2) * (1 + c.level * 0.055) * cd * cc;
}

export function teamPower(state: MobaState, team: MobaTeam): number {
  let total = 0;
  for (const c of state.champions) if (c.team === team && c.alive) total += championPower(c, state.t);
  return total;
}

export function structureRange(state: MobaState, s: MobaState["structures"][number]): number {
  return s.structureKind === "nexus" ? state.rules.nexusRange : state.rules.towerRange;
}

/**
 * Enemy team power as `team` can honestly judge it: level and HP from the last
 * minute's sightings, else full HP at our average level. Abilities count as ready.
 */
function estimatedEnemyPower(state: MobaState, team: MobaTeam): number {
  const known = new Map(knownEnemies(state, team, 60).map((e) => [e.id, e]));
  const ours = state.champions.filter((c) => c.team === team);
  const avgLevel = Math.round(ours.reduce((n, c) => n + c.level, 0) / ours.length);
  let total = 0;
  for (const c of state.champions) {
    if (c.team === team || !c.alive) continue;
    const seen = known.get(c.id);
    const level = seen?.level ?? avgLevel;
    // Items are on the scoreboard once a champion has been seen.
    const stats = statsFor(c.champ, level, seen ? c.items : []);
    total += championPower(
      {
        ...c,
        level,
        stats,
        hp: seen?.hp ?? stats.hp,
        maxHp: seen?.maxHp ?? stats.hp,
        statuses: [],
        cds: { Q: 0, W: 0, R: 0 },
        castLockUntil: 0,
      },
      state.t,
    );
  }
  return total;
}

export function localFight(
  state: MobaState,
  team: MobaTeam,
  x: number,
  y: number,
  radius = 9,
  options: { ignoreTower?: boolean } = {},
): {
  allyPower: number;
  enemyPower: number;
  allyCount: number;
  enemyCount: number;
  ratio: number;
  underEnemyTower: boolean;
  towerUnsafe: boolean;
  alliedMinions: number;
  enemyMinions: number;
} {
  let allyPower = 0;
  let enemyPower = 0;
  let allyCount = 0;
  let enemyCount = 0;
  for (const c of state.champions) {
    if (!c.alive) continue;
    if (dist(c.x, c.y, x, y) > radius) continue;
    if (c.team === team) {
      allyPower += championPower(c, state.t);
      allyCount += 1;
    } else if (isChampionVisibleTo(state, team, c)) {
      enemyPower += championPower(c, state.t);
      enemyCount += 1;
    }
  }
  let alliedMinions = 0;
  let enemyMinions = 0;
  for (const m of state.minions) {
    if (!m.alive) continue;
    if (dist(m.x, m.y, x, y) > radius) continue;
    if (m.team === team) alliedMinions += 1;
    else enemyMinions += 1;
  }
  allyPower += alliedMinions * 24;
  enemyPower += enemyMinions * 24;

  const enemyTeam = enemyOf(team);
  let underEnemyTower = false;
  let towerUnsafe = false;
  let towerPenalty = 0;
  for (const s of state.structures) {
    if (!s.alive || s.team !== enemyTeam) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    const range = structureRange(state, s) + 0.4;
    if (dist(s.x, s.y, x, y) > range + 1.5) continue;
    underEnemyTower = true;
    // Is an allied minion currently tanking the tower? If not, a dive is unsafe.
    const tanked = state.minions.some((m) => m.alive && m.team === team && dist(m.x, m.y, s.x, s.y) <= range + 0.5);
    if (!tanked) towerUnsafe = true;
    if (!options.ignoreTower) towerPenalty += (s.structureKind === "nexus" ? 700 : 520) * (1 + state.t / 900);
  }
  const ratio = allyPower / Math.max(1, enemyPower + towerPenalty);
  return { allyPower, enemyPower, allyCount, enemyCount, ratio, underEnemyTower, towerUnsafe, alliedMinions, enemyMinions };
}

export function buildTeamView(state: MobaState, team: MobaTeam): TeamView {
  const enemy = enemyOf(team);
  const dir = advanceDir(team);
  const lanes = {} as Record<Lane, LaneView>;
  for (const lane of LANES) {
    const ownOuter = structureFor(state, team, lane, "outer");
    const ownInner = structureFor(state, team, lane, "inner");
    const enemyOuter = structureFor(state, enemy, lane, "outer");
    const enemyInner = structureFor(state, enemy, lane, "inner");
    const ourMinions = state.minions.filter((m) => m.alive && m.lane === lane && m.team === team);
    const enemyMinions = state.minions.filter((m) => m.alive && m.lane === lane && m.team === enemy);
    // "Front" is the most advanced blue->red s. Blue wants large s, red wants small s.
    const ourFrontS = ourMinions.length === 0 ? null : team === "blue" ? Math.max(...ourMinions.map((m) => m.s)) : Math.min(...ourMinions.map((m) => m.s));
    const enemyFrontS = enemyMinions.length === 0 ? null : enemy === "blue" ? Math.max(...enemyMinions.map((m) => m.s)) : Math.min(...enemyMinions.map((m) => m.s));

    const ownDefTower = ownOuter?.alive ? ownOuter : ownInner?.alive ? ownInner : null;
    const enemyAtkTower = enemyOuter?.alive ? enemyOuter : enemyInner?.alive ? enemyInner : null;
    let allyChampions = 0;
    let enemyChampions = 0;
    for (const c of state.champions) {
      if (!c.alive) continue;
      const laneInfo = championLane(c);
      if (laneInfo.lane === lane || laneInfo.dist < 5.5) {
        if (c.team === team) allyChampions += 1;
        else if (isChampionVisibleTo(state, team, c)) enemyChampions += 1;
      }
    }
    let threat = 0;
    if (ownDefTower) {
      for (const c of state.champions) {
        if (!c.alive || c.team !== enemy) continue;
        if (!isChampionVisibleTo(state, team, c)) continue;
        if (dist(c.x, c.y, ownDefTower.x, ownDefTower.y) <= 11) threat += 0.32;
      }
      for (const m of enemyMinions) {
        if (dist(m.x, m.y, ownDefTower.x, ownDefTower.y) <= 8) threat += 0.045;
      }
      if (ownDefTower.hp / ownDefTower.maxHp < 0.45) threat += 0.16;
    } else {
      const nexus = nexusFor(state, team);
      for (const c of state.champions) {
        if (c.alive && c.team === enemy && isChampionVisibleTo(state, team, c) && dist(c.x, c.y, nexus.x, nexus.y) <= 11) threat += 0.4;
      }
      for (const m of enemyMinions) if (dist(m.x, m.y, nexus.x, nexus.y) <= 8) threat += 0.06;
      threat += 0.25;
    }
    // Only visible enemy champions raise threat; fog hides rotations until a
    // ward, minion or structure sees them.
    let push = 0;
    if (enemyAtkTower) {
      for (const m of ourMinions) if (dist(m.x, m.y, enemyAtkTower.x, enemyAtkTower.y) <= 9) push += 0.11;
      for (const c of state.champions) {
        if (c.alive && c.team === team && dist(c.x, c.y, enemyAtkTower.x, enemyAtkTower.y) <= 11) push += 0.05;
      }
      if (enemyAtkTower.hp / enemyAtkTower.maxHp < 0.4) push += 0.2;
      // A lane with no enemy defenders is more attractive to push.
      if (enemyChampions === 0 && ourMinions.length >= 3) push += 0.15;
    } else if (enemyNexusMaybeExposed(state, enemy)) {
      push += 0.55;
    }
    const farm = Math.min(0.7, 0.35 + (ourMinions.length + enemyMinions.length) * 0.025);
    lanes[lane] = {
      lane,
      length: laneLengthFor(lane),
      ownOuter: ownDefTower,
      ownInner: ownInner?.alive ? ownInner : null,
      enemyOuter: enemyAtkTower,
      enemyInner: enemyInner?.alive ? enemyInner : null,
      ourMinions: ourMinions.length,
      enemyMinions: enemyMinions.length,
      ourFrontS,
      enemyFrontS,
      allyChampions,
      enemyChampions,
      threat: Math.min(1, threat),
      push: Math.min(1, push),
      farm: Math.min(1, farm),
    };
    void dir;
  }
  const power = teamPower(state, team);
  const enemyPower = estimatedEnemyPower(state, team);
  const towersDown = state.structures.filter((s) => s.team === enemy && s.structureKind === "tower" && !s.alive).length;
  const towersLost = state.structures.filter((s) => s.team === team && s.structureKind === "tower" && !s.alive).length;
  return {
    team,
    t: state.t,
    lanes,
    power,
    enemyPower,
    lead: (power - enemyPower) / Math.max(1, enemyPower),
    enemyNexusExposed: nexusFor(state, enemy).exposed,
    ownNexusExposed: nexusFor(state, team).exposed,
    towersDown,
    towersLost,
  };
}

function enemyNexusMaybeExposed(state: MobaState, enemy: MobaTeam): boolean {
  return nexusFor(state, enemy).exposed;
}

function laneLengthFor(lane: Lane): number {
  // Derived from lane endpoints through lanePoint is opaque; use authored waypoint span.
  const a = lanePoint(lane, 0);
  const b = lanePoint(lane, 1);
  const p = lanePoint(lane, 0.5);
  return Math.hypot(a.x - p.x, a.y - p.y) + Math.hypot(b.x - p.x, b.y - p.y) + 10;
}

export function nextItemInfo(c: MobaChampion): { item: ItemDef; owned: number; wanted: number } | null {
  const item = nextItem(c.champ, c.items, c.build);
  if (!item) return null;
  return {
    item,
    owned: c.items.filter((x) => x === item.id).length,
    wanted: c.build.filter((x) => x === item.id).length,
  };
}

export function canAffordNextItem(c: MobaChampion): boolean {
  const info = nextItemInfo(c);
  return !!info && c.gold >= info.item.cost;
}

export function safeToRecall(state: MobaState, c: MobaChampion, radius = 10): boolean {
  if (!c.alive) return false;
  if (state.t - c.lastDamagedTick < 1.8) return false;
  if (isStunned(c, state.t) || hasStatus(c, "root", state.t)) return false;
  for (const e of state.champions) {
    if (e.alive && e.team !== c.team && isChampionVisibleTo(state, c.team, e) && dist(e.x, e.y, c.x, c.y) <= radius) return false;
  }
  for (const m of state.minions) {
    if (m.alive && m.team !== c.team && dist(m.x, m.y, c.x, c.y) <= 6) return false;
  }
  // Don't channel while standing inside an active enemy tower with no wave cover.
  const fight = localFight(state, c.team, c.x, c.y, 8);
  if (fight.underEnemyTower && fight.towerUnsafe) return false;
  return true;
}

export function inOwnFountain(team: MobaTeam, x: number, y: number): boolean {
  const f = FOUNTAIN[team];
  return Math.hypot(x - f.x, y - f.y) <= MOBA_MAP.fountainRadius;
}

export function desireDefault(): Record<Lane, LaneDesire> {
  return { top: { push: 0.15, defend: 0.15, farm: 0.6 }, mid: { push: 0.15, defend: 0.15, farm: 0.65 }, bot: { push: 0.15, defend: 0.15, farm: 0.6 } };
}

export function baseTeamAi(): MobaTeamAi {
  return {
    goal: "LANE",
    goalSinceTick: 0,
    goalReason: "initial lane assignments",
    desires: desireDefault(),
    nextStrategyTick: 0,
    nextAssignmentTick: 0,
  };
}

export function championById(state: MobaState, id: string): MobaChampion | null {
  return findChampion(state, id);
}
