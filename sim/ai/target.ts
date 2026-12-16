/**
 * Targeting v1 (§9.3) + Decision lerp toward focus (§8.4).
 * Reach / Teamwork follow-call per Appendix R #4.
 * Focus slot ×1.25 score only (no hard override) — R #3 S2-6 / v4 probe.
 * Lock ×1.25 on killability — §9.3 L1128.
 */
import { CHAMPIONS, type ChampClass } from "../../data/champions/defs.js";
import type { Constants } from "../constants.js";
import { distPointToSegment } from "../geometry.js";
import { inOwnSanctuary } from "../map.js";
import { isBanished, isLocked, isRooted } from "../status.js";
import type { FocusConvergence, ResolvedSlotOrder } from "../strategy.js";
import type { Team, Teamfight, UnitId, UnitState } from "../types.js";
import { callFollowSlack, clamp, targetBreadth } from "./attributes.js";
import { estTtk } from "./dps.js";

/** §9.3 L1125 class value table. */
const VALUE: Record<ChampClass, number> = {
  Marksman: 1.3,
  Mage: 1.15,
  Assassin: 1.1,
  Enchanter: 1.05,
  Fighter: 0.95,
  Tank: 0.75,
};

function dist(a: UnitState, b: UnitState): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Appendix R #4 reach: 1 if in range or eta ≤ 1.5 s;
 * else 1 / (1 + 0.4*d + 0.08*d*d) with d = eta − 1.5 (+ − × ÷ only).
 */
export function reachFactor(self: UnitState, target: UnitState): number {
  const d = dist(self, target);
  const eta = d / Math.max(0.1, self.stats.ms);
  if (d <= self.stats.range || eta <= 1.5) return 1.0;
  const dd = eta - 1.5;
  return 1 / (1 + 0.4 * dd + 0.08 * dd * dd);
}

export interface TargetingScoreOpts {
  c: Constants;
  focusId: UnitId | null;
  peeling: boolean;
  tactic: "hold_the_pit" | "hunt" | "starve";
  currentTarget: UnitId | null;
  zoneOccupiedByTarget: boolean;
  isolated: boolean;
  all: UnitState[];
  intentTarget: Partial<Record<UnitId, UnitId | null>>;
  coachFocusSlot?: string | null;
  coachFocusMult?: number;
  teamwork?: number;
  tf?: Teamfight;
  /** exp/objectives points: Hunt values enemies standing on a point ×1.3. */
  points?: ReadonlyArray<{ x: number; y: number; r: number }>;
  /** Blueprint focus convergence policy (opt-in via MatchConfig.strategy). */
  focusConvergence?: FocusConvergence;
  /** Blueprint per-slot order (opt-in via MatchConfig.strategy). */
  slotOrder?: ResolvedSlotOrder | null;
}

export interface TargetScoreEntry {
  id: UnitId;
  score: number;
  factors: {
    value: number;
    killability: number;
    reach: number;
    sticky: number;
    call: number;
    tactic: number;
    role: number;
    slotTarget?: string;
  };
}

interface TargetingParts {
  value: number;
  killability: number;
  reach: number;
  sticky: number;
  call: number;
  tactic: number;
  role: number;
  slotTarget?: string;
  score: number;
}

function targetingScoreParts(self: UnitState, target: UnitState, opts: TargetingScoreOpts): TargetingParts {
  if (!target.alive || isBanished(target.status)) {
    return { value: 0, killability: 0, reach: 0, sticky: 0, call: 0, tactic: 0, role: 0, score: 0 };
  }
  if (inOwnSanctuary(target.team, target.x, target.y, opts.c)) {
    return { value: 0, killability: 0, reach: 0, sticky: 0, call: 0, tactic: 0, role: 0, score: 0 };
  }

  const slotTarget = opts.slotOrder?.target;
  const cls = CHAMPIONS[target.champ]?.class ?? "Fighter";
  const missing = 1 - target.hp / Math.max(1, target.max_hp);
  // §9.3 L1125 VALUE × (1 + 0.4 × missing_hp); coach Focus slot ×1.25 (§12 L1352 / R #3).
  const hpFactor = slotTarget === "lowest_hp" ? 1 + 1.4 * missing : 1 + 0.4 * missing;
  let value = (VALUE[cls] ?? 1) * hpFactor;
  if (slotTarget === "lowest_hp" && target.hp / Math.max(1, target.max_hp) < 0.35) {
    value *= 1.5;
  }
  if (opts.coachFocusSlot && target.slot === opts.coachFocusSlot) value *= opts.coachFocusMult ?? 1.25;

  const ttk = estTtk(self, target, opts.all, opts.intentTarget);
  let killability = 1 / (ttk + 0.5);
  // Lock ×1.25 on killability (§9.3 L1128). exp combo: ×2.2 so allies converge
  // on the locked body (CC → burst). Blueprint cc_target: ×2.6 on locked or rooted.
  if (slotTarget === "cc_target") {
    if (isLocked(target.status) || isRooted(target.status)) killability *= 2.6;
  } else if (isLocked(target.status)) {
    killability *= opts.tf?.combo ? 2.2 : 1.25;
  }

  let reach = reachFactor(self, target);
  if (
    slotTarget === "priority_slot" &&
    opts.slotOrder?.priority_slot &&
    target.slot === opts.slotOrder.priority_slot &&
    (opts.slotOrder.position === "flank_north" || opts.slotOrder.position === "flank_south")
  ) {
    reach = Math.min(1.0, reach * 1.35);
  }
  const sticky = opts.currentTarget === target.id ? 1.25 : 1.0;

  // §9.3 / R #4: call factor is 1.30 on the L1 focus, else 1.00.
  let call = 1.0;
  if (opts.focusId === target.id) {
    if (slotTarget === "team_focus") {
      call = 1.65;
    } else if (opts.focusConvergence === "loose") {
      call = 1.15;
    } else if (opts.focusConvergence === "hard") {
      call = 1.55;
    } else {
      call = 1.3;
    }
  }
  if (opts.peeling) call = 0.85;

  let tactic = 1.0;
  if (opts.tactic === "hunt" && (cls === "Marksman" || cls === "Mage")) tactic = 1.2;
  if (opts.tactic === "hold_the_pit" && opts.zoneOccupiedByTarget) tactic = 1.2;
  if (opts.tactic === "starve" && opts.isolated) tactic = 1.2;
  if (opts.tactic === "hunt" && opts.points?.some((p) => Math.hypot(target.x - p.x, target.y - p.y) <= p.r)) {
    tactic *= 1.3;
  }

  const ward = 1.0;
  const role = opts.tf?.roles ? roleMult(self, target) : 1.0;
  let score = value * killability * reach * sticky * call * tactic * ward * role;

  if (slotTarget === "nearest_safe") {
    const dSelfTarget = dist(self, target);
    score *= 1 / (1 + 0.35 * dSelfTarget);
    let blocked = false;
    for (const b of opts.all) {
      if (!b.alive || b.team !== target.team || b.id === target.id || isBanished(b.status)) continue;
      const bCls = CHAMPIONS[b.champ]?.class ?? "Fighter";
      if (bCls !== "Tank" && bCls !== "Fighter") continue;
      if (dist(self, b) >= dSelfTarget - 0.5) continue;
      const dot = (b.x - self.x) * (target.x - self.x) + (b.y - self.y) * (target.y - self.y);
      if (dot <= 0) continue;
      if (distPointToSegment(b.x, b.y, self.x, self.y, target.x, target.y) <= 2.5) {
        blocked = true;
        break;
      }
    }
    if (blocked) score *= 0.45;
  } else if (slotTarget === "priority_slot") {
    if (opts.slotOrder?.priority_slot && target.slot === opts.slotOrder.priority_slot) {
      score *= 2.1;
    }
  } else if (slotTarget === "peel_carry") {
    const guardSlot = opts.slotOrder?.bodyguard_slot ?? "adc";
    const ally = opts.all.find(
      (a) => a.alive && a.team === self.team && a.slot === guardSlot && !isBanished(a.status),
    );
    if (ally) {
      if (dist(target, ally) <= 4.5) score *= 2.4;
      if (opts.intentTarget[target.id] === ally.id) score *= 1.6;
    }
  }

  return { value, killability, reach, sticky, call, tactic, role, ...(slotTarget ? { slotTarget } : {}), score };
}

export function targetingScore(self: UnitState, target: UnitState, opts: TargetingScoreOpts): number {
  return targetingScoreParts(self, target, opts).score;
}

/**
 * S3 target-switch margin: default 1.4. With `attr_decisions`, Decision
 * scales how readily a unit abandons its current target (low Decision
 * switches on smaller advantages, high Decision is more deliberate).
 */
export function targetSwitchGate(
  self: Pick<UnitState, "attrs">,
  tf?: Teamfight,
): number {
  let gate = 1.4;
  if (tf?.attr_decisions === true) {
    gate = clamp(1.25 + 0.006 * ((self.attrs.decision ?? 50) - 50), 1.15, 1.65);
  }
  // S1 explicit value margin: committed behaviour keeps its target unless a
  // candidate is clearly better.
  if (tf?.behavior_commitment === true) gate = Math.max(gate, 1.5);
  return gate;
}

/** exp/teamfight-dynamics role split (not build spec). */
export function isDiver(u: UnitState): boolean {
  return (CHAMPIONS[u.champ]?.class ?? "Fighter") === "Assassin" || u.slot === "jungle";
}

export function isFrontline(u: UnitState): boolean {
  const c = CHAMPIONS[u.champ]?.class ?? "Fighter";
  return (c === "Tank" || c === "Fighter") && !isDiver(u);
}

function roleMult(self: UnitState, target: UnitState): number {
  const tc = CHAMPIONS[target.champ]?.class ?? "Fighter";
  const backline = tc === "Marksman" || tc === "Mage" || tc === "Enchanter";
  if (isDiver(self)) return backline ? 1.8 : 0.7;
  if (isFrontline(self)) return 1 / (1 + 0.25 * dist(self, target));
  return 1.0;
}

/**
 * Appendix R6-7(d) Teamwork follow-call:
 * follow if local_score < call_score × clamp(1 + 0.01·(T − 50), 0.70, 1.40).
 * Disengage calls are always followed (handled by caller).
 */
export function shouldFollowFocus(
  callScore: number,
  localScore: number,
  teamwork: number,
  slackBonus = 0,
): boolean {
  return localScore < callScore * (callFollowSlack(teamwork) + slackBonus);
}

export function chooseFocus(
  selfTeam: Team,
  units: UnitState[],
  sc: UnitState,
  fightIds: UnitId[],
  opts: {
    c: Constants;
    tactic: "hold_the_pit" | "hunt" | "starve";
    zoneCenter: [number, number];
    zoneR: number;
    intentTarget: Partial<Record<UnitId, UnitId | null>>;
    coachFocusSlot?: string | null;
    coachFocusMult?: number;
  },
): UnitId | null {
  const enemies = units.filter(
    (u) =>
      u.alive &&
      u.team !== selfTeam &&
      fightIds.includes(u.id) &&
      !isBanished(u.status) &&
      !inOwnSanctuary(u.team, u.x, u.y, opts.c),
  );
  if (enemies.length === 0) return null;

  // Focus is a ×1.25 score multiplier only — no hard-return (R #3 / v4 probe).
  const blend = clamp((sc.attrs.decision - 20) / 60, 0, 1);
  let bestId: UnitId | null = null;
  let bestScore = -1;
  for (const e of enemies) {
    const d = dist(sc, e);
    const closestScore = 1 / (d + 0.5);
    const trueScore = targetingScore(sc, e, {
      c: opts.c,
      focusId: null,
      peeling: false,
      tactic: opts.tactic,
      currentTarget: null,
      zoneOccupiedByTarget:
        Math.hypot(e.x - opts.zoneCenter[0], e.y - opts.zoneCenter[1]) <= opts.zoneR,
      isolated: !units.some(
        (a) => a.alive && a.team === e.team && a.id !== e.id && dist(a, e) <= 4,
      ),
      all: units,
      intentTarget: opts.intentTarget,
      coachFocusSlot: opts.coachFocusSlot,
      coachFocusMult: opts.coachFocusMult,
    });
    const score = closestScore * (1 - blend) + trueScore * blend;
    if (score > bestScore) {
      bestScore = score;
      bestId = e.id;
    }
  }
  return bestId;
}

export function pickUnitTarget(
  self: UnitState,
  enemies: UnitState[],
  opts: {
    c: Constants;
    focusId: UnitId | null;
    peeling: boolean;
    peelDiverId: UnitId | null;
    tactic: "hold_the_pit" | "hunt" | "starve";
    currentTarget: UnitId | null;
    zoneCenter: [number, number];
    zoneR: number;
    all: UnitState[];
    intentTarget: Partial<Record<UnitId, UnitId | null>>;
    coachFocusSlot?: string | null;
    coachFocusMult?: number;
    teamwork?: number;
    commitDisengage?: boolean;
    tf?: Teamfight;
    points?: ReadonlyArray<{ x: number; y: number; r: number }>;
    focusConvergence?: FocusConvergence;
    slotOrder?: ResolvedSlotOrder | null;
    /** Q1 trace: report the top-3 local target scores with factors. */
    onScores?: (entries: TargetScoreEntry[]) => void;
    /** S2: when set, choose among near-best targets with Decision-gated weighted random. */
    aiRandom?: () => number;
  },
): UnitId | null {
  if (opts.peeling && opts.peelDiverId) {
    opts.onScores?.([]);
    return opts.peelDiverId;
  }

  let legal = enemies.filter(
    (e) => e.alive && !isBanished(e.status) && !inOwnSanctuary(e.team, e.x, e.y, opts.c),
  );
  if (legal.length === 0) return null;
  // S3 option breadth: Decision sets how many nearby candidate targets are
  // scored. Focus / current target are always kept so commitment survives.
  if (opts.tf?.attr_decisions === true && legal.length > 1) {
    const k = targetBreadth(self.attrs.decision ?? 50);
    const keep = new Set<UnitId>();
    if (opts.focusId) keep.add(opts.focusId);
    if (opts.currentTarget) keep.add(opts.currentTarget);
    const ordered = [...legal].sort(
      (a, b) => dist(self, a) - dist(self, b) || a.index - b.index,
    );
    legal = ordered.filter((e, idx) => idx < k || keep.has(e.id));
  }
  // Round 3 `target_cap` or blueprint `focus_convergence`: skip enemies that already have `cap` allies on them.
  const cap =
    opts.focusConvergence !== undefined
      ? opts.focusConvergence === "loose"
        ? 2
        : opts.focusConvergence === "standard"
          ? 3
          : undefined
      : opts.tf?.target_cap;
  if (cap) {
    const on = (e: UnitState) =>
      Object.entries(opts.intentTarget).filter(
        ([id, t]) => t === e.id && id !== self.id && id.startsWith(self.team),
      ).length;
    const open = legal.filter((e) => on(e) < cap);
    if (open.length > 0) legal = open;
  }

  const partsOf = (e: UnitState, asFocus: boolean): TargetingParts =>
    targetingScoreParts(self, e, {
      c: opts.c,
      focusId: asFocus ? e.id : null,
      peeling: opts.peeling,
      tactic: opts.tactic,
      currentTarget: opts.currentTarget,
      zoneOccupiedByTarget:
        Math.hypot(e.x - opts.zoneCenter[0], e.y - opts.zoneCenter[1]) <= opts.zoneR,
      isolated: !opts.all.some(
        (a) => a.alive && a.team === e.team && a.id !== e.id && dist(a, e) <= 4,
      ),
      all: opts.all,
      intentTarget: opts.intentTarget,
      coachFocusSlot: opts.coachFocusSlot,
      coachFocusMult: opts.coachFocusMult,
      teamwork: opts.teamwork ?? self.attrs.teamwork,
      tf: opts.tf,
      points: opts.points,
      focusConvergence: opts.focusConvergence,
      slotOrder: opts.slotOrder,
    });
  const scoreOf = (e: UnitState, asFocus: boolean): number => partsOf(e, asFocus).score;

  if (opts.commitDisengage && opts.focusId) {
    const f = legal.find((e) => e.id === opts.focusId);
    if (f) {
      opts.onScores?.([]);
      return f.id;
    }
  }

  const scored: TargetScoreEntry[] = [];
  const localScores: Array<{ id: UnitId; score: number }> = [];
  let localBest: { id: UnitId; score: number } | null = null;
  for (const e of legal) {
    const parts = partsOf(e, false);
    const s = parts.score;
    if (opts.aiRandom || opts.onScores) localScores.push({ id: e.id, score: s });
    if (opts.onScores) {
      scored.push({
        id: e.id,
        score: s,
        factors: {
          value: parts.value,
          killability: parts.killability,
          reach: parts.reach,
          sticky: parts.sticky,
          call: parts.call,
          tactic: parts.tactic,
          role: parts.role,
          ...(parts.slotTarget ? { slotTarget: parts.slotTarget } : {}),
        },
      });
    }
    if (!localBest || s > localBest.score) localBest = { id: e.id, score: s };
  }
  if (opts.onScores) {
    scored.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    opts.onScores(scored.slice(0, 3));
  }
  if (!localBest) return null;

  // exp roles: divers and the front line play their own target, not the call.
  // Blueprint `nearest_safe` also disables team-focus override.
  const ownsTarget =
    (!!opts.tf?.roles && (isDiver(self) || isFrontline(self))) ||
    opts.slotOrder?.target === "nearest_safe";
  if (opts.focusId && !ownsTarget) {
    const focusUnit = legal.find((e) => e.id === opts.focusId);
    if (focusUnit) {
      const callScore = scoreOf(focusUnit, true);
      const tw = opts.teamwork ?? self.attrs.teamwork;
      const slackBonus = opts.slotOrder?.target === "team_focus" ? 0.25 : 0;
      if (shouldFollowFocus(callScore, localBest.score, tw, slackBonus)) return focusUnit.id;
    }
  }

  // S2 dual utility (opt-in): Decision sets how wide the near-best set is;
  // within it choose by weighted random on the dedicated seeded AI stream.
  if (opts.aiRandom && localScores.length > 1) {
    const best = Math.max(...localScores.map((s) => s.score));
    if (best > 0) {
      const decision = self.attrs.decision ?? 50;
      // High Decision -> only very close alternatives (>= 92% of best); low Decision
      // opens up to ~60%. Below threshold choices are dropped (no obviously wrong picks).
      const keepFrac = clamp(0.86 + 0.003 * (decision - 50), 0.60, 0.98);
      const near = localScores.filter((s) => s.score >= best * keepFrac - 1e-9);
      if (near.length > 1) {
        const total = near.reduce((n, s) => n + s.score, 0);
        let roll = opts.aiRandom() * total;
        let chosen = near[near.length - 1]!;
        for (const s of near) {
          roll -= s.score;
          if (roll <= 0) {
            chosen = s;
            break;
          }
        }
        localBest = chosen;
      }
    }
  }

  if (opts.currentTarget && localBest.id !== opts.currentTarget) {
    const cur = legal.find((e) => e.id === opts.currentTarget);
    if (cur) {
      const currentScore = scoreOf(cur, cur.id === opts.focusId);
      if (localBest.score < currentScore * targetSwitchGate(self, opts.tf)) return opts.currentTarget;
    }
  }
  return localBest.id;
}
