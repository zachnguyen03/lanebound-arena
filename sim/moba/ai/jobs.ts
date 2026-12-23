import { FOUNTAIN, laneDir, lanePoint, MOBA_MAP, NEXUS_POS } from "../map.js";
import { chooseCampForChampion } from "../camp_ai_helpers.js";
import { findCamp } from "../camps.js";
import type { MobaCamp } from "../types.js";
import { championClass, enemyOf, ROLE_HOME_LANE } from "../rules.js";
import type { Lane, MobaChampion, MobaState, MobaTeam, Role } from "../types.js";
import { groupAnchor, laneAnchor } from "./anchors.js";
import { decisionDue } from "./decision.js";
import { locatedEnemies } from "./perception.js";
import { followTicks } from "./skill.js";
import { farBehind, takenIn, underAttack } from "./engage.js";
import { activeWards } from "../wards.js";
import { canAffordNextItem, hpRatio, inOwnFountain, safeToRecall } from "./valuations.js";

export type DirectiveMode = "farm" | "push" | "defend" | "fight" | "retreat" | "recall" | "idle";

export type Formation = "front" | "mid" | "back";

export interface JobDirective {
  anchorX: number;
  anchorY: number;
  mode: DirectiveMode;
  /** This leg of a flight crosses a tower range: walk it without stepping round the tower. */
  underTower?: boolean;
  /** The objective this one was sent to take, and where to ward on the way. */
  campId?: string;
  wardAt?: { x: number; y: number };
  /** The champion this one was called to fight; the anchor is its place around them. */
  calledTargetId?: string;
  /** Can the micro layer attack enemy structures while executing this job? */
  allowStructure: boolean;
  /** True when the hero should not move, attack or cast this tick. */
  holdStill: boolean;
  startedRecall: boolean;
  /** Lane this job focuses, used by micro safety checks. */
  lane: "top" | "mid" | "bot" | null;
  /** Role-specific team-fight formation assignment. */
  formation?: Formation;
  /** Decision-tree leaf label for tracing. */
  node?: string;
  reason?: string;
}

function homeFountain(team: MobaTeam): { x: number; y: number } {
  return FOUNTAIN[team];
}

/** The next leg of the way to safety, or home with no way stored. */
function flee(c: MobaChampion): { anchorX: number; anchorY: number; underTower?: boolean } {
  const leg = c.fleeRoute?.[0] ?? FOUNTAIN[c.team];
  return { anchorX: leg.x, anchorY: leg.y, underTower: "underTower" in leg && leg.underTower === true };
}

function clampCoord(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.max(1.2, Math.min(MOBA_MAP.width - 1.2, x)),
    y: Math.max(1.2, Math.min(MOBA_MAP.height - 1.2, y)),
  };
}

/** Sideways place in a grouped formation: one per role, so no two champions aim at the same spot. */
const GROUP_SLOT: Record<Role, number> = { top: 0.9, jungle: 1.8, mid: -0.9, adc: 0, support: -1.8 };

function formationFor(c: MobaChampion): Formation {
  const cls = championClass(c.champ);
  if (c.slot === "support" || cls === "Enchanter" || cls === "Marksman" || cls === "Mage") return "back";
  if (cls === "Tank" || cls === "Fighter") return "front";
  return "mid";
}

function laneForwardDir(lane: Lane, s: number, team: MobaTeam): { x: number; y: number } {
  const d = laneDir(lane, s);
  const sign = team === "blue" ? 1 : -1;
  return { x: d.x * sign, y: d.y * sign };
}

function baseTowardEnemyDir(team: MobaTeam): { x: number; y: number } {
  const enemy = enemyOf(team);
  const dx = NEXUS_POS[enemy].x - NEXUS_POS[team].x;
  const dy = NEXUS_POS[enemy].y - NEXUS_POS[team].y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}

/** No enemy wave or enemy champion near `p`, as the team knows it. */
function quiet(state: MobaState, team: MobaTeam, p: { x: number; y: number }, wasQuiet: boolean): boolean {
  // The gap between the two keeps an enemy at the edge from turning the defender to and fro.
  const near = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y) <= (wasQuiet ? 10 : 14);
  return !state.minions.some((m) => m.alive && m.team !== team && near(m)) && !locatedEnemies(state, team).some(near);
}

/** Pick one living river objective for the whole team (centroid-nearest, id tie-break). */
function groupObjective(state: MobaState, team: MobaTeam): MobaCamp | null {
  if (farBehind(state, team)) return null;
  let n = 0;
  let cx = 0;
  let cy = 0;
  for (const c of state.champions) {
    if (!c.alive || c.team !== team) continue;
    cx += c.x;
    cy += c.y;
    n += 1;
  }
  if (n > 0) {
    cx /= n;
    cy /= n;
  }
  let best: MobaCamp | null = null;
  let bestD = Infinity;
  for (const camp of state.camps ?? []) {
    if (!camp.alive || camp.kind !== "objective") continue;
    const d = Math.hypot(camp.x - (n > 0 ? cx : camp.x), camp.y - (n > 0 ? cy : camp.y));
    const score = d - (camp.archetype === "leviathan" ? 4 : 0);
    if (score < bestD - 1e-9 || (Math.abs(score - bestD) <= 1e-9 && best && camp.id < best.id)) {
      best = camp;
      bestD = score;
    }
  }
  return best;
}

function nearestAllyCarry(state: MobaState, c: MobaChampion, maxDist: number): MobaChampion | null {
  let best: MobaChampion | null = null;
  let bestD = maxDist + 1e-9;
  for (const a of state.champions) {
    if (!a.alive || a.team !== c.team || a.id === c.id) continue;
    if (a.slot !== "adc" && a.slot !== "mid") continue;
    const d = Math.hypot(a.x - c.x, a.y - c.y);
    const score = d + (a.slot === "adc" ? 0 : 1.5);
    if (score < bestD) {
      best = a;
      bestD = score;
    }
  }
  return best;
}

/**
 * Role-aware formation offset: tanks/fighters lead, carries/mages sit backline,
 * supports tether to their carry and junglers/assassins take a flank angle.
 */
function formationAnchor(
  state: MobaState,
  c: MobaChampion,
  base: { x: number; y: number },
  dir: { x: number; y: number },
  lane: Lane | null,
  mode: "group" | "close" | "defend" | "push" | "farm" | "gank",
): { x: number; y: number } {
  const formation = formationFor(c);
  const cls = championClass(c.champ);
  let x = base.x;
  let y = base.y;
  const forward = (amount: number) => {
    x += dir.x * amount;
    y += dir.y * amount;
  };
  // Red's sideways is blue's mirrored with the map, not rotated.
  const flip = c.team === "blue" ? 1 : -1;
  const side = { x: -dir.y * flip, y: dir.x * flip };
  const lateral = (amount: number) => {
    x += side.x * amount;
    y += side.y * amount;
  };

  if (mode === "group" || mode === "close") {
    if (c.slot === "support" || cls === "Enchanter") {
      const carry = nearestAllyCarry(state, c, 18);
      if (carry && Math.hypot(carry.x - base.x, carry.y - base.y) <= 16) {
        x = carry.x - dir.x * 1.3 + side.x * 0.6;
        y = carry.y - dir.y * 1.3 + side.y * 0.6;
      } else {
        forward(-2.0);
      }
    } else {
      // Assassins and junglers go slightly ahead, to flank instead of collapsing into the ball.
      forward(formation === "front" ? 1.4 : formation === "back" ? -1.8 : cls === "Assassin" || c.slot === "jungle" ? 0.6 : -0.3);
      lateral(GROUP_SLOT[c.slot]);
    }
  } else if (mode === "defend") {
    if (formation === "front") forward(0.7);
    else if (formation === "back") forward(-1.5);
    if (c.slot === "support" || cls === "Enchanter") {
      const carry = nearestAllyCarry(state, c, 13);
      if (carry) {
        const fromEnemy = Math.hypot(carry.x - base.x, carry.y - base.y) < 10 ? 1 : 0;
        if (fromEnemy) {
          x = carry.x - dir.x * 0.9 + side.x * 0.5;
          y = carry.y - dir.y * 0.9 + side.y * 0.5;
        } else {
          forward(-1.9);
        }
      } else {
        forward(-1.9);
      }
    }
  } else if (mode === "push") {
    if (formation === "front") forward(0.6);
    else if (formation === "back") forward(-1.3);
    if (c.slot === "support" || cls === "Enchanter") {
      const carry = nearestAllyCarry(state, c, 12);
      if (carry) {
        x = carry.x - dir.x * 0.4 + side.x * 1.0;
        y = carry.y - dir.y * 0.4 + side.y * 1.0;
      } else forward(-1.6);
    }
  } else if (mode === "farm") {
    if (c.slot === "support" || cls === "Enchanter") {
      const carry = nearestAllyCarry(state, c, 14);
      if (carry) {
        // Stand on the enemy side of the carry (peel / pressure stance).
        x = carry.x + dir.x * 1.4 + side.x * 0.5;
        y = carry.y + dir.y * 1.4 + side.y * 0.5;
      } else {
        forward(-1.4);
      }
    } else if (formation === "back") {
      forward(-0.4);
    }
  } else if (mode === "gank") {
    if (lane) {
      const flank = c.slot === "support" ? -1.7 : 1.5;
      lateral(flank);
      forward(-0.3);
    }
  }
  return clampCoord(x, y);
}

/**
 * Translate the current assignment into a positional intent. This layer does
 * not choose attack targets or casts; it answers "where should I be, and what
 * stance am I in?" for the micro layer.
 */
export function computeDirective(state: MobaState, c: MobaChampion): JobDirective {
  const team = c.team;
  const enemy = enemyOf(team);
  const lane = c.jobLane;
  const formation = formationFor(c);
  const base: JobDirective = {
    anchorX: c.x,
    anchorY: c.y,
    mode: "idle",
    allowStructure: false,
    holdStill: false,
    startedRecall: false,
    lane,
    formation,
  };
  if (!c.alive) return { ...base, holdStill: true, node: "jobs.dead" };
  const ownFountain = inOwnFountain(team, c.x, c.y);
  const enemyNexus = state.structures.find((s) => s.team === enemy && s.structureKind === "nexus");
  const home = homeFountain(team);

  if (c.job === "recall") {
    if (c.recallStartTick !== null) {
      return {
        ...base,
        anchorX: c.x,
        anchorY: c.y,
        mode: "recall",
        holdStill: true,
        lane,
        node: "jobs.recall.channel",
        reason: `channeling recall (${Math.max(0, Math.round(((c.recallEndTick ?? c.recallStartTick) - state.tick) / 10))}s)`,
      };
    }
    if (ownFountain) {
      // Wait for healing / shopping. Buying itself is handled before the AI tick.
      if (hpRatio(c) < 0.88 || canAffordNextItem(c)) {
        return {
          ...base,
          anchorX: c.x,
          anchorY: c.y,
          mode: "recall",
          holdStill: true,
          lane,
          node: "jobs.fountain.shop_heal",
          reason: `in base at ${(hpRatio(c) * 100).toFixed(0)}% HP${canAffordNextItem(c) ? ", buying next item" : ""}`,
        };
      }
      const lanePos = c.jobLane ? laneAnchor(state, team, c.jobLane, "farm") : { x: home.x, y: home.y };
      return { ...base, anchorX: lanePos.x, anchorY: lanePos.y, mode: "farm", lane: c.jobLane, node: "jobs.fountain.leave" };
    }
    if (safeToRecall(state, c)) {
      // Human-like reaction beat: each champion begins channeling on their own
      // deterministic decision cadence (2-5 ticks) rather than snap-starting.
      if (!decisionDue(state.seed, state.tick, c.id, 211, 2, 5)) {
        const fallback = c.jobLane ? laneAnchor(state, team, c.jobLane, "defend") : { x: home.x, y: home.y };
        return {
          ...base,
          anchorX: fallback.x,
          anchorY: fallback.y,
          mode: "retreat",
          lane,
          node: "jobs.recall.wait_beat",
          reason: "safe recall window; reacting before channel start",
        };
      }
      c.recallStartTick = state.tick;
      c.recallEndTick = state.tick + Math.round(state.rules.recallS * 10);
      // Emitting happens in the micro/orchestrator layer via intent transition; avoid an import cycle.
      return {
        ...base,
        anchorX: c.x,
        anchorY: c.y,
        mode: "recall",
        holdStill: true,
        startedRecall: true,
        lane,
        node: "jobs.recall.start",
        reason: `safe recall window at ${(hpRatio(c) * 100).toFixed(0)}% HP${inOwnFountain(team, c.x, c.y) ? "" : ", wave/enemies clear"}`,
      };
    }
    // Unsafe to channel: back off toward our tower or base instead of standing in lane.
    const fallback = c.jobLane
      ? laneAnchor(state, team, c.jobLane, "defend")
      : { x: home.x, y: home.y };
    const way = c.retreating && c.fleeRoute?.length ? flee(c) : { anchorX: fallback.x, anchorY: fallback.y };
    return { ...base, ...way, mode: "retreat", lane, node: "jobs.recall.unsafe", reason: "recall unsafe: enemies or minions nearby" };
  }

  if (c.job === "retreat" || c.retreating) {
    if (ownFountain) {
      return {
        ...base,
        anchorX: c.x,
        anchorY: c.y,
        mode: "retreat",
        holdStill: hpRatio(c) < 0.85,
        lane,
        node: "jobs.retreat.fountain",
        reason: `recovering in base at ${(hpRatio(c) * 100).toFixed(0)}% HP`,
      };
    }
    return { ...base, ...flee(c), mode: "retreat", lane, node: "jobs.retreat.run", reason: "retreating to safety" };
  }

  // A fight call comes before any job, once the player has taken it in.
  const call = state.teams[team].engage;
  const place = state.teams[team].fightPlaces?.[c.id];
  if (call && place && takenIn(state, call, c)) {
    return { ...base, anchorX: place.x, anchorY: place.y, mode: "fight", node: "jobs.engage", reason: "team fight call", calledTargetId: call.targetId };
  }

  if (ownFountain) {
    // Not in a recall job: if still hurt/shopping, hold until the assignment catches up.
    if (hpRatio(c) < 0.84 || (canAffordNextItem(c) && c.gold >= 400)) {
      return {
        ...base,
        anchorX: c.x,
        anchorY: c.y,
        mode: "recall",
        holdStill: true,
        lane,
        node: "jobs.fountain.wait",
        reason: `holding in base at ${(hpRatio(c) * 100).toFixed(0)}% HP`,
      };
    }
  }

  const setup = state.teams[team].setup;
  const pit = setup?.members.includes(c.id) ? findCamp(state, setup.campId) : null;
  // A tower under attack comes first: the member's own, or the one it was sent to defend.
  const needed = underAttack(state, team, ROLE_HOME_LANE[c.slot]) || (c.job === "defend" && underAttack(state, team, c.jobLane));
  if (setup && pit && !needed) {
    // The support wards the way the enemy would come, then joins.
    const ward =
      c.slot === "support" &&
      c.wardCharges + c.controlWardCharges > 0 &&
      !activeWards(state, team).some((w) => Math.hypot(w.x - setup.wardAt.x, w.y - setup.wardAt.y) <= 4);
    const pos = ward ? setup.wardAt : formationAnchor(state, c, pit, baseTowardEnemyDir(team), null, "group");
    return {
      ...base,
      anchorX: pos.x,
      anchorY: pos.y,
      mode: "fight",
      lane: null,
      node: "jobs.setup.objective",
      reason: `set up for ${pit.name}`,
      campId: pit.id,
      wardAt: ward ? setup.wardAt : undefined,
    };
  }

  // A team job is taken up once the player has taken the call in; until then they keep farming.
  const called = c.job === "group" || c.job === "close" || c.job === "defend" || c.job === "gank";
  const job = c.job === "none" || (called && state.tick < (c.job === "gank" ? c.jobSinceTick : c.calledTick) + followTicks(c)) ? "farm" : c.job;
  const enemyDir = baseTowardEnemyDir(team);
  if (job === "group") {
    const a = groupAnchor(state, team);
    // If the enemy nexus is exposed, the group objective is the nexus.
    if (enemyNexus?.exposed) {
      const pos = formationAnchor(state, c, { x: enemyNexus.x, y: enemyNexus.y }, enemyDir, null, "close");
      return {
        ...base,
        anchorX: pos.x,
        anchorY: pos.y,
        mode: "fight",
        allowStructure: true,
        lane: null,
        node: "jobs.group.nexus",
        reason: "grouped collapse onto exposed enemy nexus",
      };
    }
    // Otherwise, a living river objective is the natural group rally point
    // unless our own exposed nexus is being threatened right now.
    const ownNexus = state.structures.find((s) => s.team === team && s.structureKind === "nexus");
    const ownThreat =
      !!ownNexus?.exposed &&
      locatedEnemies(state, team).some((e) => Math.hypot(e.x - ownNexus.x, e.y - ownNexus.y) <= 16);
    const obj = ownThreat ? null : groupObjective(state, team);
    if (obj) {
      const dx = obj.x - (NEXUS_POS[team].x + NEXUS_POS[enemy].x) / 2;
      const dy = obj.y - (NEXUS_POS[team].y + NEXUS_POS[enemy].y) / 2;
      const mag = Math.hypot(dx, dy) || 1;
      const dir = mag > 0.2 ? { x: dx / mag, y: dy / mag } : enemyDir;
      const pos = formationAnchor(state, c, { x: obj.x, y: obj.y }, dir, null, "group");
      return {
        ...base,
        anchorX: pos.x,
        anchorY: pos.y,
        mode: "fight",
        allowStructure: true,
        lane: null,
        node: "jobs.group.objective",
        reason: `contest ${obj.name} with ${formation} formation`,
      };
    }
    const pos = formationAnchor(state, c, a, enemyDir, null, "group");
    return {
      ...base,
      anchorX: pos.x,
      anchorY: pos.y,
      mode: "fight",
      allowStructure: true,
      lane: null,
      node: "jobs.group.rally",
      reason: `rally for ${formation} formation team objective`,
    };
  }
  if (job === "close") {
    const target = enemyNexus ?? { x: NEXUS_POS[enemy].x, y: NEXUS_POS[enemy].y };
    const pos = formationAnchor(state, c, target, enemyDir, null, "close");
    return {
      ...base,
      anchorX: pos.x,
      anchorY: pos.y,
      mode: "fight",
      allowStructure: true,
      lane,
      node: "jobs.close.nexus",
      reason: "close out exposed nexus",
    };
  }
  if (job === "jungle") {
    let camp = c.campTargetId ? findCamp(state, c.campTargetId) : null;
    // An objective picked before the team fell far behind is given up.
    if (!camp || !camp.alive || (camp.kind === "objective" && farBehind(state, team))) {
      camp = chooseCampForChampion(state, c, { preferCamps: true });
      c.campTargetId = camp?.id ?? null;
    }
    if (camp) {
      return {
        ...base,
        anchorX: camp.x,
        anchorY: camp.y,
        mode: "fight",
        allowStructure: false,
        lane: null,
        node: "jobs.jungle.target",
        reason: camp.kind === "objective" ? `contest ${camp.name}` : `clear ${camp.name} (${camp.side} jungle)`,
      };
    }
    // All camps dead: fall back to mid-lane farm until respawns.
    const fallbackLane = "mid";
    const fa = laneAnchor(state, team, fallbackLane, "farm");
    const fdir = laneForwardDir(fallbackLane, fa.s, team);
    const fpos = formationAnchor(state, c, fa, fdir, fallbackLane, "farm");
    return {
      ...base,
      anchorX: fpos.x,
      anchorY: fpos.y,
      mode: "farm",
      allowStructure: false,
      lane: fallbackLane,
      node: "jobs.jungle.fallback_lane",
      reason: "camps cleared — hold mid wave until respawn",
    };
  }
  if (!lane) {
    const pos = formationAnchor(state, c, home, enemyDir, null, "defend");
    return { ...base, anchorX: pos.x, anchorY: pos.y, mode: "defend", lane: null, node: "jobs.no_lane.base", reason: "regroup at base" };
  }
  if (job === "defend") {
    let a = laneAnchor(state, team, lane, "defend");
    // Nothing to hold off: farm behind our wave instead of standing at the tower for minutes.
    c.laneQuiet = quiet(state, team, a, c.laneQuiet === true);
    if (c.laneQuiet) a = laneAnchor(state, team, lane, "farm");
    const dir = laneForwardDir(lane, a.s, team);
    const pos = formationAnchor(state, c, a, dir, lane, "defend");
    return {
      ...base,
      anchorX: pos.x,
      anchorY: pos.y,
      mode: "defend",
      allowStructure: false,
      lane,
      node: "jobs.defend.lane",
      reason: `defend ${lane} as ${formation}`,
    };
  }
  if (job === "push" || job === "split") {
    const a = laneAnchor(state, team, lane, "push");
    const dir = laneForwardDir(lane, a.s, team);
    const pos = formationAnchor(state, c, a, dir, lane, "push");
    return {
      ...base,
      anchorX: pos.x,
      anchorY: pos.y,
      mode: "push",
      allowStructure: true,
      lane,
      node: job === "split" ? "jobs.split.lane" : "jobs.push.lane",
      reason: `${job === "split" ? "split-push" : "siege"} ${lane} as ${formation}`,
    };
  }
  if (job === "gank") {
    const a = laneAnchor(state, team, lane, "gank");
    const dir = laneForwardDir(lane, a.s, team);
    const pos = formationAnchor(state, c, a, dir, lane, "gank");
    return {
      ...base,
      anchorX: pos.x,
      anchorY: pos.y,
      mode: "fight",
      allowStructure: true,
      lane,
      node: "jobs.gank.lane",
      reason: `gank ${lane} via flank angle`,
    };
  }
  // farm
  const a = laneAnchor(state, team, lane, "farm");
  const dir = laneForwardDir(lane, a.s, team);
  const pos = formationAnchor(state, c, a, dir, lane, "farm");
  return {
    ...base,
    anchorX: pos.x,
    anchorY: pos.y,
    mode: "farm",
    allowStructure: false,
    lane,
    node: "jobs.farm.lane",
    reason: `farm ${lane} as ${formation}`,
  };
}

export function laneLabel(c: MobaChampion): string {
  return c.jobLane ?? (c.job === "group" || c.job === "close" ? "objective" : ROLE_HOME_LANE[c.slot] ?? "roam");
}

export { lanePoint };
