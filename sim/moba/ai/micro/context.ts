import { dist, type CombatHooks } from "../../combat.js";
import { isChampionVisibleTo } from "../../vision.js";
import type { JobKind, MobaActor, MobaCamp, MobaChampion, MobaState, MobaTeam } from "../../types.js";
import type { JobDirective } from "../jobs.js";
import {
  championPersonality,
  diveSafety,
  readCombat,
  structureAggroOn,
  type CombatRead,
  type DiveSafety,
} from "../outplay.js";
import { hpRatio, isArmed, localFight, structureRange } from "../valuations.js";
import { safeDestination } from "./movement.js";

/** What the phases of one champion tick share. Built once, after ward placement (wards change vision). */
export interface MicroContext {
  state: MobaState;
  c: MobaChampion;
  directive: JobDirective;
  hooks: CombatHooks;
  mode: JobDirective["mode"];
  job: JobKind;
  anchor: { x: number; y: number };
  /** The anchor moved out of enemy tower range, except while retreating or recalling. */
  safeAnchor: { x: number; y: number };
  ratio: number;
  read: CombatRead;
  personality: ReturnType<typeof championPersonality>;
  enemyChampsNear: MobaChampion[];
  fight: ReturnType<typeof localFight>;
  nearOwnTower: boolean;
  towerAggro: ReturnType<typeof structureAggroOn>;
  /** Lazy and cached: the value is the one at first use. */
  getDive: (e: MobaChampion) => DiveSafety;
  getEnemyRead: (e: MobaChampion) => CombatRead;
}

/** What target selection decided; casting and execution act on it. */
export interface MicroPlan {
  target: MobaActor | null;
  championTarget: MobaChampion | null;
  championEngage: MobaChampion | null;
  campEngage: MobaCamp | null;
  attackReason: string;
  shouldChase: boolean;
  backOffPush: boolean;
  baiting: boolean;
}

export function finishIntent(c: MobaChampion, text: string): void {
  c.intent = text;
}

/** True when `x, y` is in range of one of our structures. */
export function ownTowerNear(state: MobaState, team: MobaTeam, x: number, y: number): boolean {
  for (const s of state.structures) {
    if (!s.alive || s.team !== team || !isArmed(s)) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    if (dist(x, y, s.x, s.y) <= structureRange(state, s)) return true;
  }
  return false;
}

/** Local fight ratio around an enemy rather than around us. */
export function targetCentricRatio({ state, c }: MicroContext, e: MobaChampion): number {
  const f = localFight(state, c.team, e.x, e.y, 9);
  return f.ratio * (ownTowerNear(state, c.team, e.x, e.y) ? 1.2 : 1);
}

export function buildContext(
  state: MobaState,
  c: MobaChampion,
  directive: JobDirective,
  hooks: CombatHooks,
): MicroContext {
  const t = state.t;

  const mode = directive.mode;
  const anchor = { x: directive.anchorX, y: directive.anchorY };
  const safeAnchor = mode === "retreat" || mode === "recall" ? anchor : safeDestination(state, c, anchor);
  const job = (c.job === "none" ? "farm" : c.job) as JobKind;
  const ratio = hpRatio(c);
  const read = readCombat(c, t);
  const personality = championPersonality(state.seed, c.id);
  const enemyChampsNear = state.champions.filter(
    (e) => e.alive && e.team !== c.team && dist(e.x, e.y, c.x, c.y) <= 11 && isChampionVisibleTo(state, c.team, e),
  );
  const fight = localFight(state, c.team, c.x, c.y, 10);
  const nearOwnTower = ownTowerNear(state, c.team, c.x, c.y);
  const towerAggro = structureAggroOn(state, c);

  const diveCache = new Map<string, DiveSafety>();
  const enemyReadCache = new Map<string, CombatRead>();
  const getEnemyRead = (e: MobaChampion): CombatRead => {
    let r = enemyReadCache.get(e.id);
    if (!r) {
      r = readCombat(e, t);
      enemyReadCache.set(e.id, r);
    }
    return r;
  };
  const getDive = (e: MobaChampion): DiveSafety => {
    let d = diveCache.get(e.id);
    if (!d) {
      d = diveSafety(state, c, e, { read, targetRead: getEnemyRead(e) });
      diveCache.set(e.id, d);
    }
    return d;
  };


  return {
    state, c, directive, hooks, mode, job, anchor, safeAnchor, ratio, read, personality,
    enemyChampsNear, fight, nearOwnTower, towerAggro, getDive, getEnemyRead,
  };
}
