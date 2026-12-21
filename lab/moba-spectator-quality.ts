/**
 * MOBA Exhibition — spectator / watchability quality harness.
 *
 * Usage:
 *   npx tsx lab/moba-spectator-quality.ts --seeds 8
 *   npx tsx lab/moba-spectator-quality.ts --seeds 8 --json
 *   npx tsx lab/moba-spectator-quality.ts --seeds 4 --out /tmp/moba-spectator.json
 *
 * Runs deterministic matches with `ai_trace: true` through the public
 * `simulateMoba` API, derives pace/watchability/AI/performance metrics from
 * events + frames + aiTrace, and prints a human summary plus a compact JSON
 * report. Thresholds live in SPECTATOR_QUALITY_THRESHOLDS and are documented
 * in apps/moba-exhibition/docs/spectator-quality.md.
 *
 * Also exports the pure metric helpers so tests and future camera/AI harnesses
 * can reuse the same definitions.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  NEXUS_POS,
  closestLanePoint,
  defaultMobaConfig,
  simulateMoba,
  type Lane,
  type MobaChampionFrame,
  type MobaConfig,
  type MobaEvent,
  type MobaFrame,
  type MobaResult,
  type MobaTeam,
} from "../sim/moba/index.js";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type Region = Lane | "river" | "unknown";

export interface FightEvent {
  t: number;
  tick: number;
  seq: number;
  kind: "cast" | "hit" | "attack" | "kill";
  actorId: string | null;
  targetId: string | null;
  participants: string[];
  pos: { x: number; y: number } | null;
  skill: string | null;
  damage: number;
  weight: number;
}

export interface ActionWindow {
  startT: number;
  endT: number;
  durationSec: number;
  x: number | null;
  y: number | null;
  region: Region;
  participants: string[];
  participantCount: number;
  teamCounts: { blue: number; red: number };
  kills: number;
  casts: number;
  hits: number;
  attacks: number;
  eventCount: number;
  killWindow: boolean;
  multiChampion: boolean;
  teamfight: boolean;
  events: FightEvent[];
}

export interface ActionWindowConfig {
  /** Max seconds between consecutive combat events in one cluster. */
  timeGapSec: number;
  /** Max world-unit distance from cluster centroid to join. */
  spaceRadius: number;
  /** Minimum distinct champions for a non-kill cluster to qualify. */
  minParticipants: number;
  /** Minimum fight events for a non-kill cluster to qualify. */
  minEvents: number;
}

export const ACTION_WINDOW_DEFAULTS: ActionWindowConfig & {
  deadTimePadSec: number;
  deadStretchSec: number;
  hotspotGrid: number;
  splitToleranceSec: number;
  splitMinDistance: number;
  multiChampionMin: number;
  teamfightMin: number;
  goldSwingThreshold: number;
  killSwingThreshold: number;
  comebackGoldThreshold: number;
} = {
  timeGapSec: 6,
  spaceRadius: 12,
  minParticipants: 2,
  minEvents: 2,
  deadTimePadSec: 5,
  deadStretchSec: 20,
  hotspotGrid: 12,
  splitToleranceSec: 4,
  splitMinDistance: 12,
  multiChampionMin: 4,
  teamfightMin: 6,
  goldSwingThreshold: 500,
  killSwingThreshold: 2,
  comebackGoldThreshold: 500,
};

export interface DeadTimeStats {
  coverageRatio: number;
  deadTimeRatio: number;
  deadTimeSec: number;
  longestDeadStretchSec: number;
  deadStretches: number;
}

export interface SplitLaneStats {
  simultaneousPairs: number;
  overlapSec: number;
  windowsInvolved: number;
}

export interface LeadPoint {
  t: number;
  goldDiff: number;
  totalGold: number;
  killDiff: number;
  towerDiff: number;
}

export interface LeadSwingStats {
  killLeadSwings: number;
  goldLeadSwings: number;
  objectiveSwings: number;
  largestGoldComeback: number;
  largestKillComeback: number;
  maxGoldLead: number;
  maxGoldLeadTeam: MobaTeam | null;
  finalGoldDiff: number;
  finalKillDiff: number;
  finalTowerDiff: number;
  closeMatch: boolean;
}

export interface Hotspot {
  cell: string;
  x: number;
  y: number;
  region: Region;
  count: number;
  share: number;
}

export interface SpectatorQualityMatchReport {
  seed: number;
  digest: string;
  winner: string;
  ended: boolean;
  endReason: string;
  durationSec: number;
  durationMin: number;
  pacing: {
    kills: number;
    killsPerMin: number;
    towerKills: number;
    firstKillT: number | null;
    firstTowerT: number | null;
    firstNexusExposedT: number | null;
    maxLevel: number;
    objectiveEvents: number;
    firstObjectiveT: number | null;
  };
  watchability: {
    actionWindows: number;
    actionWindowDurationSec: number;
    actionWindowsPer10Min: number;
    avgActionWindowSec: number;
    longestActionWindowSec: number;
    fightEventCount: number;
    deadTimeRatio: number;
    deadTimeSec: number;
    coverageRatio: number;
    longestDeadStretchSec: number;
    deadStretches: number;
    multiChampionFights: number;
    teamfights: number;
    teamfightConcentration: {
      eventShare: number;
      killShare: number;
      timeShare: number;
    };
    actionHotspots: Hotspot[];
    hotspotCount: number;
    topHotspotShare: number;
    laneActionShare: Record<"top" | "mid" | "bot" | "river" | "unknown", number>;
    splitLane: SplitLaneStats;
    leadSwings: LeadSwingStats;
    overextension: {
      towerDiveDeaths: number;
      enemyHalfDeaths: number;
      structureExecutedDeaths: number;
    };
    cameraInterest: {
      combatEventCount: number;
      eventsPerMin: number;
      eventsPerActionWindow: number;
      killWindowShare: number;
      hotspotCells: number;
      topHotspotShare: number;
      splitLanePairs: number;
    };
  };
  ai: {
    goalChanges: number;
    goalChangesPerMin: number;
    goalChangesPerTeamPerMin: number;
    goalChangesByTeam: { blue: number; red: number };
    assignmentChanges: number;
    assignmentChangesPerChampMin: number;
    jobKindCounts: Record<string, number>;
    recallStarts: number;
    recallCompletes: number;
    recallInterrupted: number;
    retreats: number;
    coachCalls: number;
    coachCallKinds: Record<string, number>;
    traceEntries: number;
    tracePerMin: number;
    traceTypes: Record<string, number>;
    uniqueReasons: number;
    scoredEntriesShare: number;
    gankAssignments: number;
    gankTraceEntries: number;
    jungleObjectiveEvents: number;
    jungleObjectiveEventTypes: Record<string, number>;
  };
  sim: {
    ms: number;
    eventCount: number;
    frameCount: number;
    renderFrameCount: number;
    tickCount: number;
  };
}

export interface StatSummary {
  n: number;
  min: number | null;
  median: number | null;
  p90: number | null;
  max: number | null;
}

export interface SpectatorQualityAggregate {
  matchCount: number;
  winners: { blue: number; red: number; draw: number; none: number };
  endedCount: number;
  nexusEnds: number;
  nexusEndRate: number;
  hardCapEnds: number;
  hardCapRate: number;
  uniqueDigests: number;
  digestUnique: boolean;
  metrics: Record<string, StatSummary>;
  rates: {
    multiChampionFightMatchRate: number;
    teamfightMatchRate: number;
    splitLaneMatchRate: number;
    goldLeadSwingMatchRate: number;
    comebackMatchRate: number;
  };
}

export interface QualityCheck {
  id: string;
  label: string;
  actual: string;
  target: string;
  pass: boolean;
}

export interface SpectatorQualityReport {
  config: {
    seeds: number[];
    seedBase: number;
    seedStep: number;
    frames: boolean;
    bluePicks: string[];
    redPicks: string[];
  };
  matches: SpectatorQualityMatchReport[];
  aggregate: SpectatorQualityAggregate;
  checks: QualityCheck[];
  passed: boolean;
}

export const SPECTATOR_QUALITY_THRESHOLDS = {
  allMatchesEnded: true,
  nexusEndRateMin: 0.75,
  hardCapRateMax: 0.25,
  medianDurationMinRange: [12, 20] as [number, number],
  medianKillsPerMinRange: [1, 6] as [number, number],
  medianFirstKillSecMax: 420,
  medianFirstTowerSecMax: 780,
  minMatchMaxLevel: 8,
  medianActionWindowsMin: 12,
  medianActionWindowsPer10MinMin: 4,
  medianDeadTimeRatioMax: 0.55,
  medianMultiChampionFightsMin: 4,
  teamfightMatchRateMin: 0.25,
  splitLaneMatchRateMin: 0.4,
  goldLeadSwingMatchRateMin: 0.4,
  medianTracePerMinMin: 5,
  goalChangesPerTeamPerMinMax: 15,
  assignmentChangesPerChampMinMax: 6,
  allDigestsUnique: true,
  medianSimMsMax: 5000,
  p90SimMsMax: 10000,
  framesCollected: true,
  topHotspotShareMax: 0.85,
} as const;

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

function safeDiv(n: number, d: number): number {
  return d > 0 && Number.isFinite(d) ? n / d : 0;
}

export function summarizeNumbers(values: readonly number[], digits = 2): StatSummary {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return { n: 0, min: null, median: null, p90: null, max: null };
  const at = (i: number): number => sorted[Math.max(0, Math.min(n - 1, i))]!;
  const median = n % 2 === 1 ? at(Math.floor(n / 2)) : (at(n / 2 - 1) + at(n / 2)) / 2;
  const p90 = at(Math.ceil(0.9 * n) - 1);
  return {
    n,
    min: round(sorted[0]!, digits),
    median: round(median, digits),
    p90: round(p90, digits),
    max: round(sorted[n - 1]!, digits),
  };
}

function classifyRegion(x: number, y: number): Region {
  const p = closestLanePoint(x, y);
  return p.dist <= 6.5 ? p.lane : "river";
}

function countEventTypes(events: readonly MobaEvent[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const ev of events) {
    const type = typeof ev.type === "string" ? ev.type : "unknown";
    out[type] = (out[type] ?? 0) + 1;
  }
  return out;
}

function eventTime(event: MobaEvent): number {
  return typeof event.t === "number" && Number.isFinite(event.t) ? event.t : 0;
}

const OBJECTIVE_EVENT_RE = /(objective|dragon|baron|herald|elder|rift|camp|monster|scuttle|buff|turtle|grub|void)/i;

class FrameSampler {
  private readonly frames: MobaFrame[];

  constructor(frames: MobaFrame[] | undefined) {
    this.frames = Array.isArray(frames) ? frames : [];
  }

  get hasFrames(): boolean {
    return this.frames.length > 0;
  }

  frameAt(t: number): MobaFrame | null {
    const frames = this.frames;
    if (frames.length === 0) return null;
    if (t <= frames[0]!.t + 1e-9) return frames[0]!;
    let lo = 0;
    let hi = frames.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (frames[mid]!.t <= t + 1e-9) lo = mid;
      else hi = mid - 1;
    }
    return frames[lo] ?? frames[frames.length - 1] ?? null;
  }

  champion(id: string, t: number): MobaChampionFrame | null {
    const frame = this.frameAt(t);
    if (!frame) return null;
    return frame.champions.find((c) => c.id === id) ?? null;
  }

  championPos(id: string, t: number): { x: number; y: number } | null {
    const c = this.champion(id, t);
    return c ? { x: c.x, y: c.y } : null;
  }

  structureAlive(id: string, t: number): boolean | null {
    const frame = this.frameAt(t);
    if (!frame) return null;
    const s = frame.structures.find((x) => x.id === id);
    return s ? s.alive : null;
  }
}

// ---------------------------------------------------------------------------
// Fight events + action windows
// ---------------------------------------------------------------------------

function teamOfChampion(id: string, teamMap: Map<string, MobaTeam>): MobaTeam | null {
  const t = teamMap.get(id);
  if (t) return t;
  if (id.startsWith("blue:")) return "blue";
  if (id.startsWith("red:")) return "red";
  return null;
}

function uniqueIds(ids: Array<string | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Extract champion-vs-champion / kill fight events with positions from public event payloads. */
export function extractFightEvents(result: MobaResult): FightEvent[] {
  const championIds = new Set(result.state.champions.map((c) => c.id));
  const teamMap = new Map<string, MobaTeam>(result.state.champions.map((c) => [c.id, c.team]));
  const sampler = new FrameSampler(result.frames);
  const out: FightEvent[] = [];

  for (const e of result.events) {
    const type = str(e.type) ?? "";
    const t = eventTime(e);
    const tick = typeof e.tick === "number" ? e.tick : Math.round(t * 10);
    const seq = typeof e.seq === "number" ? e.seq : out.length;

    if (type === "ability_cast") {
      const actorId = str(e.unit_id);
      const targetId = str(e.target_id);
      const skill = str(e.skill);
      const targetIsChamp = targetId !== null && championIds.has(targetId);
      const enemyTarget =
        targetIsChamp &&
        actorId !== null &&
        teamOfChampion(actorId, teamMap) !== null &&
        teamOfChampion(targetId, teamMap) !== null &&
        teamOfChampion(actorId, teamMap) !== teamOfChampion(targetId, teamMap);
      // Include enemy-targeted casts, all ultimates (big visual/cooldown beats), and
      // skip quiet Q/W farming on minions (their damage is captured by ability_hit if it
      // lands on a champion).
      if (!enemyTarget && skill !== "R") continue;
      const aimX = num(e.x);
      const aimY = num(e.y);
      const casterX = num(e.caster_x);
      const casterY = num(e.caster_y);
      const pos =
        casterX !== null && casterY !== null
          ? { x: casterX, y: casterY }
          : aimX !== null && aimY !== null
            ? { x: aimX, y: aimY }
            : actorId
              ? sampler.championPos(actorId, t)
              : null;
      out.push({
        t,
        tick,
        seq,
        kind: "cast",
        actorId,
        targetId,
        participants: uniqueIds([actorId, targetIsChamp ? targetId : null]),
        pos,
        skill,
        damage: 0,
        weight: skill === "R" ? 2.4 : 1.25,
      });
      continue;
    }

    if (type === "ability_hit") {
      const targetId = str(e.target_id);
      const sourceId = str(e.source_id);
      const tk = str(e.target_kind);
      const targetIsChamp = targetId !== null && championIds.has(targetId);
      const sourceTeam = sourceId ? teamOfChampion(sourceId, teamMap) : null;
      const targetTeam = targetId ? teamOfChampion(targetId, teamMap) : null;
      const onChampion =
        tk === "champion" ||
        (targetIsChamp && sourceTeam !== null && targetTeam !== null && sourceTeam !== targetTeam);
      if (!onChampion) continue;
      const hx = num(e.x);
      const hy = num(e.y);
      const pos =
        hx !== null && hy !== null
          ? { x: hx, y: hy }
          : targetId
            ? sampler.championPos(targetId, t)
            : sourceId
              ? sampler.championPos(sourceId, t)
              : null;
      out.push({
        t,
        tick,
        seq,
        kind: "hit",
        actorId: sourceId,
        targetId,
        participants: uniqueIds([
          sourceId && championIds.has(sourceId) ? sourceId : null,
          targetIsChamp ? targetId : null,
        ]),
        pos,
        skill: str(e.skill),
        damage: num(e.damage) ?? 0,
        weight: 0.8,
      });
      continue;
    }

    if (type === "basic_attack") {
      const actorId = str(e.unit_id);
      const targetId = str(e.target_id);
      const tk = str(e.target_kind);
      const targetIsChamp = targetId !== null && championIds.has(targetId);
      const actorTeam = actorId ? teamOfChampion(actorId, teamMap) : null;
      const targetTeam = targetId ? teamOfChampion(targetId, teamMap) : null;
      const onChampion =
        tk === "champion" ||
        (targetIsChamp && actorTeam !== null && targetTeam !== null && actorTeam !== targetTeam);
      if (!onChampion) continue;
      const tx = num(e.target_x);
      const ty = num(e.target_y);
      const sx = num(e.source_x);
      const sy = num(e.source_y);
      const pos =
        tx !== null && ty !== null
          ? { x: tx, y: ty }
          : sx !== null && sy !== null
            ? { x: sx, y: sy }
            : targetId
              ? sampler.championPos(targetId, t)
              : null;
      out.push({
        t,
        tick,
        seq,
        kind: "attack",
        actorId,
        targetId,
        participants: uniqueIds([
          actorId && championIds.has(actorId) ? actorId : null,
          targetIsChamp ? targetId : null,
        ]),
        pos,
        skill: null,
        damage: num(e.damage) ?? 0,
        weight: 0.45,
      });
      continue;
    }

    if (type === "champion_killed") {
      const victimId = str(e.victim_id);
      const killerId = str(e.killer_id);
      const killerKind = str(e.killer_kind);
      const assistIds = Array.isArray(e.assists)
        ? e.assists.filter((x): x is string => typeof x === "string" && championIds.has(x))
        : [];
      const participants = uniqueIds([
        victimId && championIds.has(victimId) ? victimId : victimId,
        killerId && championIds.has(killerId) ? killerId : null,
        ...assistIds,
      ]);
      const ex = num(e.x);
      const ey = num(e.y);
      const pos =
        victimId && sampler.hasFrames
          ? sampler.championPos(victimId, t)
          : ex !== null && ey !== null
            ? { x: ex, y: ey }
            : victimId
              ? sampler.championPos(victimId, t)
              : null;
      out.push({
        t,
        tick,
        seq,
        kind: "kill",
        actorId: killerKind === "champion" ? killerId : null,
        targetId: victimId,
        participants,
        pos,
        skill: null,
        damage: 0,
        weight: 2.2,
      });
    }
  }

  out.sort((a, b) => a.t - b.t || a.seq - b.seq);
  return out;
}

interface MutableCluster {
  startT: number;
  endT: number;
  lastT: number;
  sumX: number;
  sumY: number;
  posN: number;
  participantSet: Set<string>;
  events: FightEvent[];
  kills: number;
  casts: number;
  hits: number;
  attacks: number;
  dead: boolean;
}

function newCluster(ev: FightEvent): MutableCluster {
  return {
    startT: ev.t,
    endT: ev.t,
    lastT: ev.t,
    sumX: ev.pos?.x ?? 0,
    sumY: ev.pos?.y ?? 0,
    posN: ev.pos ? 1 : 0,
    participantSet: new Set(ev.participants),
    events: [ev],
    kills: ev.kind === "kill" ? 1 : 0,
    casts: ev.kind === "cast" ? 1 : 0,
    hits: ev.kind === "hit" ? 1 : 0,
    attacks: ev.kind === "attack" ? 1 : 0,
    dead: false,
  };
}

function addEventToCluster(c: MutableCluster, ev: FightEvent): void {
  c.startT = Math.min(c.startT, ev.t);
  c.endT = Math.max(c.endT, ev.t);
  c.lastT = Math.max(c.lastT, ev.t);
  if (ev.pos) {
    c.sumX += ev.pos.x;
    c.sumY += ev.pos.y;
    c.posN += 1;
  }
  for (const id of ev.participants) c.participantSet.add(id);
  c.events.push(ev);
  if (ev.kind === "kill") c.kills += 1;
  else if (ev.kind === "cast") c.casts += 1;
  else if (ev.kind === "hit") c.hits += 1;
  else c.attacks += 1;
}

function mergeClusters(target: MutableCluster, other: MutableCluster): void {
  target.startT = Math.min(target.startT, other.startT);
  target.endT = Math.max(target.endT, other.endT);
  target.lastT = Math.max(target.lastT, other.lastT);
  target.sumX += other.sumX;
  target.sumY += other.sumY;
  target.posN += other.posN;
  for (const id of other.participantSet) target.participantSet.add(id);
  for (const ev of other.events) target.events.push(ev);
  target.kills += other.kills;
  target.casts += other.casts;
  target.hits += other.hits;
  target.attacks += other.attacks;
  other.dead = true;
}

/**
 * Single-linkage-ish time/space clustering of fight events.
 * Qualifying windows need both teams, >=2 participants and >=2 events,
 * or any kill (execute/tower kills still count as a beat).
 */
export function computeActionWindows(
  fightEvents: readonly FightEvent[],
  teamMap: Map<string, MobaTeam> = new Map(),
  cfg: Partial<ActionWindowConfig> = {},
): ActionWindow[] {
  const timeGapSec = cfg.timeGapSec ?? ACTION_WINDOW_DEFAULTS.timeGapSec;
  const spaceRadius = cfg.spaceRadius ?? ACTION_WINDOW_DEFAULTS.spaceRadius;
  const minParticipants = cfg.minParticipants ?? ACTION_WINDOW_DEFAULTS.minParticipants;
  const minEvents = cfg.minEvents ?? ACTION_WINDOW_DEFAULTS.minEvents;

  const sorted = fightEvents.slice().sort((a, b) => a.t - b.t || a.seq - b.seq);
  const all: MutableCluster[] = [];
  let active: MutableCluster[] = [];

  for (const ev of sorted) {
    active = active.filter((c) => !c.dead && ev.t - c.lastT <= timeGapSec + 1e-9);
    const candidates: MutableCluster[] = [];
    for (const c of active) {
      if (c.posN > 0 && ev.pos) {
        const cx = c.sumX / c.posN;
        const cy = c.sumY / c.posN;
        if (Math.hypot(ev.pos.x - cx, ev.pos.y - cy) > spaceRadius + 1e-9) continue;
      }
      candidates.push(c);
    }

    if (candidates.length === 0) {
      const c = newCluster(ev);
      all.push(c);
      active.push(c);
      continue;
    }

    let target = candidates[0]!;
    let bestScore = Infinity;
    for (const c of candidates) {
      const score =
        c.posN > 0 && ev.pos
          ? Math.hypot(ev.pos.x - c.sumX / c.posN, ev.pos.y - c.sumY / c.posN) - (ev.t - c.lastT) * 0.01
          : ev.t - c.lastT;
      if (score < bestScore - 1e-9) {
        bestScore = score;
        target = c;
      }
    }
    for (const c of candidates) {
      if (c === target) continue;
      mergeClusters(target, c);
      const idx = active.indexOf(c);
      if (idx >= 0) active.splice(idx, 1);
    }
    addEventToCluster(target, ev);
  }

  const windows: ActionWindow[] = [];
  for (const c of all) {
    if (c.dead) continue;
    const participants = [...c.participantSet].sort();
    let blue = 0;
    let red = 0;
    for (const id of participants) {
      const team = teamOfChampion(id, teamMap);
      if (team === "blue") blue += 1;
      else if (team === "red") red += 1;
    }
    const bothTeams = blue > 0 && red > 0;
    const qualifies =
      (participants.length >= minParticipants && bothTeams && c.events.length >= minEvents) || c.kills >= 1;
    if (!qualifies) continue;
    const x = c.posN > 0 ? c.sumX / c.posN : null;
    const y = c.posN > 0 ? c.sumY / c.posN : null;
    const durationSec = Math.max(0, c.endT - c.startT);
    const participantCount = participants.length;
    windows.push({
      startT: c.startT,
      endT: c.endT,
      durationSec,
      x,
      y,
      region: x !== null && y !== null ? classifyRegion(x, y) : "unknown",
      participants,
      participantCount,
      teamCounts: { blue, red },
      kills: c.kills,
      casts: c.casts,
      hits: c.hits,
      attacks: c.attacks,
      eventCount: c.events.length,
      killWindow: c.kills > 0,
      multiChampion: participantCount >= ACTION_WINDOW_DEFAULTS.multiChampionMin,
      teamfight: participantCount >= ACTION_WINDOW_DEFAULTS.teamfightMin,
      events: c.events.sort((a, b) => a.t - b.t || a.seq - b.seq),
    });
  }
  windows.sort((a, b) => a.startT - b.startT || a.endT - b.endT);
  return windows;
}

// ---------------------------------------------------------------------------
// Dead time, hotspots, split-lane
// ---------------------------------------------------------------------------

export function computeDeadTime(
  windows: readonly Pick<ActionWindow, "startT" | "endT">[],
  durationSec: number,
  padSec: number = ACTION_WINDOW_DEFAULTS.deadTimePadSec,
  stretchSec: number = ACTION_WINDOW_DEFAULTS.deadStretchSec,
): DeadTimeStats {
  if (durationSec <= 0) {
    return {
      coverageRatio: 0,
      deadTimeRatio: 0,
      deadTimeSec: 0,
      longestDeadStretchSec: 0,
      deadStretches: 0,
    };
  }
  const intervals: Array<[number, number]> = [];
  for (const w of windows) {
    const a = Math.max(0, w.startT - padSec);
    const b = Math.min(durationSec, w.endT + padSec);
    if (b >= a) intervals.push([a, b]);
  }
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1] + 1e-9) {
      last[1] = Math.max(last[1], iv[1]);
    } else {
      merged.push([iv[0], iv[1]]);
    }
  }
  let covered = 0;
  for (const [a, b] of merged) covered += b - a;
  const gaps: number[] = [];
  let cursor = 0;
  for (const [a, b] of merged) {
    if (a > cursor + 1e-9) gaps.push(a - cursor);
    cursor = Math.max(cursor, b);
  }
  if (cursor < durationSec - 1e-9) gaps.push(durationSec - cursor);
  const longest = gaps.length > 0 ? Math.max(...gaps) : 0;
  const deadStretches = gaps.filter((g) => g >= stretchSec - 1e-9).length;
  const deadTimeSec = Math.max(0, durationSec - covered);
  return {
    coverageRatio: covered / durationSec,
    deadTimeRatio: deadTimeSec / durationSec,
    deadTimeSec,
    longestDeadStretchSec: longest,
    deadStretches,
  };
}

export function computeSplitLaneStats(
  windows: readonly ActionWindow[],
  toleranceSec: number = ACTION_WINDOW_DEFAULTS.splitToleranceSec,
  minDistance: number = ACTION_WINDOW_DEFAULTS.splitMinDistance,
): SplitLaneStats {
  let simultaneousPairs = 0;
  let overlapSec = 0;
  const involved = new Set<number>();
  for (let i = 0; i < windows.length; i++) {
    const a = windows[i]!;
    if (a.x === null || a.y === null) continue;
    for (let j = i + 1; j < windows.length; j++) {
      const b = windows[j]!;
      if (b.startT > a.endT + toleranceSec + 1e-9) break;
      if (b.x === null || b.y === null) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const separated =
        d >= minDistance ||
        (a.region !== b.region && a.region !== "unknown" && b.region !== "unknown" && d >= 6);
      if (!separated) continue;
      simultaneousPairs += 1;
      overlapSec += Math.max(0, Math.min(a.endT, b.endT) - Math.max(a.startT, b.startT));
      involved.add(i);
      involved.add(j);
    }
  }
  return { simultaneousPairs, overlapSec, windowsInvolved: involved.size };
}

// ---------------------------------------------------------------------------
// Lead swings / comebacks
// ---------------------------------------------------------------------------

export function computeLeadTimeline(result: MobaResult): LeadPoint[] {
  const points: LeadPoint[] = [];
  const frames = Array.isArray(result.frames) ? result.frames : [];

  if (frames.length >= 2) {
    for (const frame of frames) {
      let goldBlue = 0;
      let goldRed = 0;
      let killBlue = 0;
      let killRed = 0;
      for (const c of frame.champions) {
        if (c.team === "blue") {
          goldBlue += c.goldEarned;
          killBlue += c.kills;
        } else {
          goldRed += c.goldEarned;
          killRed += c.kills;
        }
      }
      let towerBlue = 0;
      let towerRed = 0;
      for (const s of frame.structures) {
        if (s.kind !== "tower" || s.alive) continue;
        if (s.team === "red") towerBlue += 1;
        else towerRed += 1;
      }
      points.push({
        t: frame.t,
        goldDiff: goldBlue - goldRed,
        totalGold: goldBlue + goldRed,
        killDiff: killBlue - killRed,
        towerDiff: towerBlue - towerRed,
      });
    }
  } else {
    const gold: Record<MobaTeam, number> = { blue: 0, red: 0 };
    const kills: Record<MobaTeam, number> = { blue: 0, red: 0 };
    const towers: Record<MobaTeam, number> = { blue: 0, red: 0 };
    const rules = result.state.rules;
    for (const ev of result.events) {
      const type = str(ev.type) ?? "";
      const t = eventTime(ev);
      let changed = false;
      if (type === "minion_kill") {
        const team = str(ev.team);
        const g = num(ev.gold) ?? 0;
        if (team === "blue" || team === "red") {
          gold[team] += g;
          changed = true;
        }
      } else if (type === "champion_killed") {
        const killerKind = str(ev.killer_kind);
        const killerTeam = str(ev.killer_team);
        if (killerKind === "champion" && (killerTeam === "blue" || killerTeam === "red")) {
          kills[killerTeam] += 1;
          gold[killerTeam] += (num(rules.killGold) ?? 250) + (Array.isArray(ev.assists) ? ev.assists.length : 0) * (rules.assistGold ?? 70);
          changed = true;
        }
      } else if (type === "structure_destroyed") {
        const killerTeam = str(ev.killer_team);
        if ((killerTeam === "blue" || killerTeam === "red") && str(ev.structure_kind) !== "nexus") {
          towers[killerTeam] += 1;
          gold[killerTeam] += rules.towerGold ?? 200;
          changed = true;
        }
      }
      if (changed) {
        points.push({
          t,
          goldDiff: gold.blue - gold.red,
          totalGold: gold.blue + gold.red,
          killDiff: kills.blue - kills.red,
          towerDiff: towers.blue - towers.red,
        });
      }
    }
  }

  // Append the authoritative final state so fallback timelines also end cleanly.
  let finalGoldBlue = 0;
  let finalGoldRed = 0;
  let finalKillsBlue = 0;
  let finalKillsRed = 0;
  for (const c of result.state.champions) {
    if (c.team === "blue") {
      finalGoldBlue += c.goldEarned;
      finalKillsBlue += c.kills;
    } else {
      finalGoldRed += c.goldEarned;
      finalKillsRed += c.kills;
    }
  }
  const deadTowers = result.state.structures.filter((s) => s.structureKind === "tower" && !s.alive);
  const finalTowerBlue = deadTowers.filter((s) => s.team === "red").length;
  const finalTowerRed = deadTowers.filter((s) => s.team === "blue").length;
  const finalPoint: LeadPoint = {
    t: result.state.t,
    goldDiff: finalGoldBlue - finalGoldRed,
    totalGold: finalGoldBlue + finalGoldRed,
    killDiff: finalKillsBlue - finalKillsRed,
    towerDiff: finalTowerBlue - finalTowerRed,
  };
  const last = points[points.length - 1];
  if (!last || last.t < finalPoint.t - 1e-9 || last.goldDiff !== finalPoint.goldDiff || last.killDiff !== finalPoint.killDiff) {
    points.push(finalPoint);
  } else {
    points[points.length - 1] = finalPoint;
  }
  return points;
}

export function computeLeadSwings(timeline: readonly LeadPoint[], winner: string | null): LeadSwingStats {
  const goldThreshold = ACTION_WINDOW_DEFAULTS.goldSwingThreshold;
  const killThreshold = ACTION_WINDOW_DEFAULTS.killSwingThreshold;
  let goldSwings = 0;
  let killSwings = 0;
  let towerSwings = 0;
  let lastGoldSide = 0;
  let lastKillSide = 0;
  let lastTowerSide = 0;
  let maxGoldLead = 0;
  let maxGoldLeadTeam: MobaTeam | null = null;
  let minWinnerGold = Infinity;
  let minWinnerKill = Infinity;

  for (const p of timeline) {
    const absGold = Math.abs(p.goldDiff);
    if (absGold > maxGoldLead) {
      maxGoldLead = absGold;
      maxGoldLeadTeam = p.goldDiff > 0 ? "blue" : p.goldDiff < 0 ? "red" : null;
    }
    const goldSide = p.goldDiff >= goldThreshold ? 1 : p.goldDiff <= -goldThreshold ? -1 : 0;
    if (goldSide !== 0) {
      if (lastGoldSide !== 0 && goldSide !== lastGoldSide) goldSwings += 1;
      lastGoldSide = goldSide;
    }
    const killSide = p.killDiff >= killThreshold ? 1 : p.killDiff <= -killThreshold ? -1 : 0;
    if (killSide !== 0) {
      if (lastKillSide !== 0 && killSide !== lastKillSide) killSwings += 1;
      lastKillSide = killSide;
    }
    const towerSide = p.towerDiff >= 1 ? 1 : p.towerDiff <= -1 ? -1 : 0;
    if (towerSide !== 0) {
      if (lastTowerSide !== 0 && towerSide !== lastTowerSide) towerSwings += 1;
      lastTowerSide = towerSide;
    }
    if (winner === "blue" || winner === "red") {
      const sign = winner === "blue" ? 1 : -1;
      minWinnerGold = Math.min(minWinnerGold, p.goldDiff * sign);
      minWinnerKill = Math.min(minWinnerKill, p.killDiff * sign);
    }
  }

  const final = timeline[timeline.length - 1];
  const finalGoldDiff = final?.goldDiff ?? 0;
  const finalKillDiff = final?.killDiff ?? 0;
  const finalTowerDiff = final?.towerDiff ?? 0;
  const totalGold = final?.totalGold ?? 0;
  const comebackGold = Number.isFinite(minWinnerGold) ? Math.max(0, -minWinnerGold) : 0;
  const comebackKill = Number.isFinite(minWinnerKill) ? Math.max(0, -minWinnerKill) : 0;
  return {
    killLeadSwings: killSwings,
    goldLeadSwings: goldSwings,
    objectiveSwings: towerSwings,
    largestGoldComeback: comebackGold,
    largestKillComeback: comebackKill,
    maxGoldLead,
    maxGoldLeadTeam,
    finalGoldDiff,
    finalKillDiff,
    finalTowerDiff,
    closeMatch: totalGold > 0 && Math.abs(finalGoldDiff) / totalGold <= 0.08,
  };
}

// ---------------------------------------------------------------------------
// Per-match analysis
// ---------------------------------------------------------------------------

export function analyzeMobaResult(
  seed: number,
  result: MobaResult,
  wallMs: number,
): SpectatorQualityMatchReport {
  const state = result.state;
  const events = Array.isArray(result.events) ? result.events : [];
  const frames = Array.isArray(result.frames) ? result.frames : [];
  const renderFrames = Array.isArray(result.renderFrames) ? result.renderFrames : [];
  const trace = Array.isArray(result.aiTrace) ? result.aiTrace : [];
  const sampler = new FrameSampler(frames);
  const champCount = Math.max(1, state.champions.length);
  const eventCounts = countEventTypes(events);

  const durationSec = state.t;
  const durationMin = durationSec / 60;

  // ----- pacing -----
  const matchEndEvent = events.find((e) => e.type === "match_end");
  const ended = Boolean(state.ended) || matchEndEvent !== undefined;
  const endReason =
    state.endReason ?? (matchEndEvent ? String(matchEndEvent.reason ?? "unknown") : "none");
  const kills = eventCounts.champion_killed ?? 0;
  const towerKills = events.filter(
    (e) => e.type === "structure_destroyed" && e.structure_kind === "tower",
  ).length;
  const firstKillEv = events.find((e) => e.type === "champion_killed");
  const firstTowerEv = events.find(
    (e) => e.type === "structure_destroyed" && e.structure_kind === "tower",
  );
  const firstExposedEv = events.find((e) => e.type === "nexus_exposed");
  const objectiveEvents = events.filter((e) => OBJECTIVE_EVENT_RE.test(String(e.type ?? "")));
  const firstObjectiveEv = objectiveEvents[0];
  const maxLevel = state.champions.reduce((m, c) => Math.max(m, c.level), 0);

  // ----- watchability -----
  const fightEvents = extractFightEvents(result);
  const teamMap = new Map<string, MobaTeam>(state.champions.map((c) => [c.id, c.team]));
  const windows = computeActionWindows(fightEvents, teamMap);
  const actionWindowDurationSec = windows.reduce((n, w) => n + w.durationSec, 0);
  const longestActionWindowSec = windows.reduce((m, w) => Math.max(m, w.durationSec), 0);
  const windowEvents = windows.reduce((n, w) => n + w.eventCount, 0);
  const windowKills = windows.reduce((n, w) => n + w.kills, 0);
  const deadTime = computeDeadTime(windows, durationSec);
  const multiChampionFights = windows.filter((w) => w.multiChampion).length;
  const teamfights = windows.filter((w) => w.teamfight).length;
  const multiChampWindows = windows.filter((w) => w.multiChampion);
  const multiWindowEvents = multiChampWindows.reduce((n, w) => n + w.eventCount, 0);
  const multiWindowKills = multiChampWindows.reduce((n, w) => n + w.kills, 0);
  const multiWindowDuration = multiChampWindows.reduce((n, w) => n + w.durationSec, 0);

  // Hotspots over events inside qualifying action windows.
  const grid = ACTION_WINDOW_DEFAULTS.hotspotGrid;
  const cells = Math.max(1, Math.ceil(64 / grid));
  const cellMap = new Map<
    string,
    { gx: number; gy: number; count: number; regionCounts: Record<string, number> }
  >();
  const laneCounts: Record<"top" | "mid" | "bot" | "river" | "unknown", number> = {
    top: 0,
    mid: 0,
    bot: 0,
    river: 0,
    unknown: 0,
  };
  let positionedWindowEvents = 0;
  let unpositionedWindowEvents = 0;
  for (const w of windows) {
    for (const ev of w.events) {
      if (!ev.pos) {
        laneCounts.unknown += 1;
        unpositionedWindowEvents += 1;
        continue;
      }
      const region = classifyRegion(ev.pos.x, ev.pos.y);
      laneCounts[region === "unknown" ? "unknown" : region] += 1;
      const gx = Math.max(0, Math.min(cells - 1, Math.floor(ev.pos.x / grid)));
      const gy = Math.max(0, Math.min(cells - 1, Math.floor(ev.pos.y / grid)));
      const key = `${gx},${gy}`;
      let cell = cellMap.get(key);
      if (!cell) {
        cell = { gx, gy, count: 0, regionCounts: {} };
        cellMap.set(key, cell);
      }
      cell.count += 1;
      cell.regionCounts[region] = (cell.regionCounts[region] ?? 0) + 1;
      positionedWindowEvents += 1;
    }
  }
  const positionedRegionTotal =
    laneCounts.top + laneCounts.mid + laneCounts.bot + laneCounts.river;
  const laneEventTotal = positionedRegionTotal + unpositionedWindowEvents;
  const hotspotEntries = [...cellMap.entries()].map(([key, c]) => {
    let region: Region = "unknown";
    let best = -1;
    for (const [r, n] of Object.entries(c.regionCounts)) {
      if (n > best) {
        best = n;
        region = r as Region;
      }
    }
    return {
      cell: key,
      x: (c.gx + 0.5) * grid,
      y: (c.gy + 0.5) * grid,
      region,
      count: c.count,
      share: safeDiv(c.count, positionedWindowEvents),
    };
  });
  hotspotEntries.sort((a, b) => b.count - a.count || a.cell.localeCompare(b.cell));
  const topHotspots: Hotspot[] = hotspotEntries.slice(0, 5).map((h) => ({
    cell: h.cell,
    x: round(h.x, 1),
    y: round(h.y, 1),
    region: h.region,
    count: h.count,
    share: round(h.share, 3),
  }));
  const topHotspotShare = hotspotEntries.length > 0 ? hotspotEntries[0]!.share : 0;

  const splitLane = computeSplitLaneStats(windows);
  const timeline = computeLeadTimeline(result);
  const leadSwings = computeLeadSwings(timeline, state.winner);

  // Overextension / dive deaths.
  const champById = new Map(state.champions.map((c) => [c.id, c]));
  const towers = state.structures.filter((s) => s.structureKind === "tower");
  let towerDiveDeaths = 0;
  let enemyHalfDeaths = 0;
  let structureExecutedDeaths = 0;
  for (const e of events) {
    if (e.type !== "champion_killed") continue;
    const victimId = str(e.victim_id);
    if (!victimId) continue;
    const teamRaw = str(e.victim_team);
    const victimTeam: MobaTeam | null =
      teamRaw === "blue" || teamRaw === "red" ? teamRaw : (champById.get(victimId)?.team ?? null);
    if (str(e.killer_kind) === "structure") structureExecutedDeaths += 1;
    if (!victimTeam) continue;
    const ex = num(e.x);
    const ey = num(e.y);
    const pos =
      sampler.championPos(victimId, eventTime(e)) ??
      (ex !== null && ey !== null ? { x: ex, y: ey } : null);
    if (!pos) continue;
    const enemyTeam: MobaTeam = victimTeam === "blue" ? "red" : "blue";
    const ownNexus = NEXUS_POS[victimTeam];
    const enemyNexus = NEXUS_POS[enemyTeam];
    if (
      Math.hypot(pos.x - enemyNexus.x, pos.y - enemyNexus.y) <
      Math.hypot(pos.x - ownNexus.x, pos.y - ownNexus.y)
    ) {
      enemyHalfDeaths += 1;
    }
    const inTowerRange = towers.some((tower) => {
      if (tower.team !== enemyTeam) return false;
      const aliveAt = sampler.structureAlive(tower.id, eventTime(e));
      if (aliveAt === false) return false;
      return Math.hypot(pos.x - tower.x, pos.y - tower.y) <= state.rules.towerRange + 0.5;
    });
    if (inTowerRange) towerDiveDeaths += 1;
  }

  // ----- AI quality -----
  const goalByTeam = { blue: 0, red: 0 };
  let goalChanges = 0;
  let assignments = 0;
  let retreats = 0;
  let traceCalls = 0;
  const jobKindCounts: Record<string, number> = {};
  const traceTypes: Record<string, number> = {};
  const reasons = new Set<string>();
  let scoredEntries = 0;
  let gankTraceEntries = 0;
  for (const entry of trace) {
    const type = str(entry.type) ?? "unknown";
    traceTypes[type] = (traceTypes[type] ?? 0) + 1;
    if (typeof entry.reason === "string" && entry.reason.length > 0) reasons.add(entry.reason);
    if (Array.isArray(entry.scores) && entry.scores.length > 0) scoredEntries += 1;
    if (type === "goal") {
      goalChanges += 1;
      if (entry.team === "blue") goalByTeam.blue += 1;
      else if (entry.team === "red") goalByTeam.red += 1;
    } else if (type === "assignment") {
      assignments += 1;
      const chosen = typeof entry.chosen === "string" ? entry.chosen : "";
      const base = chosen.split(":")[0] || "unknown";
      jobKindCounts[base] = (jobKindCounts[base] ?? 0) + 1;
      if (/gank|roam/i.test(chosen) || /gank|roam/i.test(String(entry.reason ?? ""))) {
        gankTraceEntries += 1;
      }
    } else if (type === "retreat") {
      retreats += 1;
    } else if (type === "call") {
      traceCalls += 1;
    }
  }

  const coachCallKinds: Record<string, number> = {};
  for (const ev of events) {
    if (ev.type !== "coach_call") continue;
    const kind = str(ev.kind) ?? "unknown";
    const lane = str(ev.lane);
    const key = lane ? `${kind}:${lane}` : kind;
    coachCallKinds[key] = (coachCallKinds[key] ?? 0) + 1;
  }
  if (Object.keys(coachCallKinds).length === 0) {
    for (const entry of trace) {
      if (entry.type !== "call") continue;
      const chosen = str(entry.chosen) ?? "unknown";
      coachCallKinds[chosen] = (coachCallKinds[chosen] ?? 0) + 1;
    }
  }
  const coachCalls = Math.max(eventCounts.coach_call ?? 0, traceCalls);

  const objectiveByType: Record<string, number> = {};
  for (const ev of objectiveEvents) {
    const type = str(ev.type) ?? "unknown";
    objectiveByType[type] = (objectiveByType[type] ?? 0) + 1;
  }
  const gankAssignments = jobKindCounts.gank ?? 0;
  const goalChangesPerMin = safeDiv(goalChanges, durationMin);
  const tracePerMin = safeDiv(trace.length, durationMin);
  const scoredEntriesShare = safeDiv(scoredEntries, trace.length);
  const recallStarts = eventCounts.recall_start ?? 0;
  const recallCompletes = eventCounts.recall_complete ?? 0;
  const recallInterrupted = eventCounts.recall_interrupted ?? 0;

  return {
    seed,
    digest: typeof result.digest === "string" ? result.digest : "",
    winner: state.winner ?? "none",
    ended,
    endReason,
    durationSec: round(durationSec, 2),
    durationMin: round(durationMin, 2),
    pacing: {
      kills,
      killsPerMin: round(safeDiv(kills, durationMin), 2),
      towerKills,
      firstKillT: firstKillEv ? round(eventTime(firstKillEv), 1) : null,
      firstTowerT: firstTowerEv ? round(eventTime(firstTowerEv), 1) : null,
      firstNexusExposedT: firstExposedEv ? round(eventTime(firstExposedEv), 1) : null,
      maxLevel,
      objectiveEvents: objectiveEvents.length,
      firstObjectiveT: firstObjectiveEv ? round(eventTime(firstObjectiveEv), 1) : null,
    },
    watchability: {
      actionWindows: windows.length,
      actionWindowDurationSec: round(actionWindowDurationSec, 2),
      actionWindowsPer10Min: round(safeDiv(windows.length, durationMin) * 10, 2),
      avgActionWindowSec: round(safeDiv(actionWindowDurationSec, windows.length), 2),
      longestActionWindowSec: round(longestActionWindowSec, 2),
      fightEventCount: fightEvents.length,
      deadTimeRatio: round(deadTime.deadTimeRatio, 3),
      deadTimeSec: round(deadTime.deadTimeSec, 1),
      coverageRatio: round(deadTime.coverageRatio, 3),
      longestDeadStretchSec: round(deadTime.longestDeadStretchSec, 1),
      deadStretches: deadTime.deadStretches,
      multiChampionFights,
      teamfights,
      teamfightConcentration: {
        eventShare: round(safeDiv(multiWindowEvents, fightEvents.length), 3),
        killShare: round(safeDiv(multiWindowKills, kills), 3),
        timeShare: round(safeDiv(multiWindowDuration, actionWindowDurationSec), 3),
      },
      actionHotspots: topHotspots,
      hotspotCount: cellMap.size,
      topHotspotShare: round(topHotspotShare, 3),
      laneActionShare: {
        top: round(safeDiv(laneCounts.top, laneEventTotal), 3),
        mid: round(safeDiv(laneCounts.mid, laneEventTotal), 3),
        bot: round(safeDiv(laneCounts.bot, laneEventTotal), 3),
        river: round(safeDiv(laneCounts.river, laneEventTotal), 3),
        unknown: round(safeDiv(laneCounts.unknown, laneEventTotal), 3),
      },
      splitLane: {
        simultaneousPairs: splitLane.simultaneousPairs,
        overlapSec: round(splitLane.overlapSec, 2),
        windowsInvolved: splitLane.windowsInvolved,
      },
      leadSwings: {
        killLeadSwings: leadSwings.killLeadSwings,
        goldLeadSwings: leadSwings.goldLeadSwings,
        objectiveSwings: leadSwings.objectiveSwings,
        largestGoldComeback: Math.round(leadSwings.largestGoldComeback),
        largestKillComeback: leadSwings.largestKillComeback,
        maxGoldLead: Math.round(leadSwings.maxGoldLead),
        maxGoldLeadTeam: leadSwings.maxGoldLeadTeam,
        finalGoldDiff: Math.round(leadSwings.finalGoldDiff),
        finalKillDiff: leadSwings.finalKillDiff,
        finalTowerDiff: leadSwings.finalTowerDiff,
        closeMatch: leadSwings.closeMatch,
      },
      overextension: {
        towerDiveDeaths,
        enemyHalfDeaths,
        structureExecutedDeaths,
      },
      cameraInterest: {
        combatEventCount: fightEvents.length,
        eventsPerMin: round(safeDiv(fightEvents.length, durationMin), 2),
        eventsPerActionWindow: round(safeDiv(windowEvents, windows.length), 2),
        killWindowShare: round(safeDiv(windows.filter((w) => w.killWindow).length, windows.length), 3),
        hotspotCells: cellMap.size,
        topHotspotShare: round(topHotspotShare, 3),
        splitLanePairs: splitLane.simultaneousPairs,
      },
    },
    ai: {
      goalChanges,
      goalChangesPerMin: round(goalChangesPerMin, 2),
      goalChangesPerTeamPerMin: round(safeDiv(goalChanges, durationMin * 2), 2),
      goalChangesByTeam: goalByTeam,
      assignmentChanges: assignments,
      assignmentChangesPerChampMin: round(safeDiv(assignments, champCount * durationMin), 2),
      jobKindCounts,
      recallStarts,
      recallCompletes,
      recallInterrupted,
      retreats,
      coachCalls,
      coachCallKinds,
      traceEntries: trace.length,
      tracePerMin: round(tracePerMin, 2),
      traceTypes,
      uniqueReasons: reasons.size,
      scoredEntriesShare: round(scoredEntriesShare, 3),
      gankAssignments,
      gankTraceEntries,
      jungleObjectiveEvents: objectiveEvents.length,
      jungleObjectiveEventTypes: objectiveByType,
    },
    sim: {
      ms: round(wallMs, 1),
      eventCount: events.length,
      frameCount: frames.length,
      renderFrameCount: renderFrames.length,
      tickCount: typeof result.tickCount === "number" ? result.tickCount : state.tick,
    },
  };
}

// ---------------------------------------------------------------------------
// Aggregate + checks
// ---------------------------------------------------------------------------

const METRIC_GETTERS: Array<[string, (m: SpectatorQualityMatchReport) => number | null]> = [
  ["durationMin", (m) => m.durationMin],
  ["kills", (m) => m.pacing.kills],
  ["killsPerMin", (m) => m.pacing.killsPerMin],
  ["towerKills", (m) => m.pacing.towerKills],
  ["firstKillT", (m) => m.pacing.firstKillT],
  ["firstTowerT", (m) => m.pacing.firstTowerT],
  ["maxLevel", (m) => m.pacing.maxLevel],
  ["objectiveEvents", (m) => m.pacing.objectiveEvents],
  ["actionWindows", (m) => m.watchability.actionWindows],
  ["actionWindowDurationSec", (m) => m.watchability.actionWindowDurationSec],
  ["actionWindowsPer10Min", (m) => m.watchability.actionWindowsPer10Min],
  ["avgActionWindowSec", (m) => m.watchability.avgActionWindowSec],
  ["longestActionWindowSec", (m) => m.watchability.longestActionWindowSec],
  ["fightEventCount", (m) => m.watchability.fightEventCount],
  ["deadTimeRatio", (m) => m.watchability.deadTimeRatio],
  ["deadTimeSec", (m) => m.watchability.deadTimeSec],
  ["longestDeadStretchSec", (m) => m.watchability.longestDeadStretchSec],
  ["deadStretches", (m) => m.watchability.deadStretches],
  ["multiChampionFights", (m) => m.watchability.multiChampionFights],
  ["teamfights", (m) => m.watchability.teamfights],
  ["teamfightEventShare", (m) => m.watchability.teamfightConcentration.eventShare],
  ["teamfightKillShare", (m) => m.watchability.teamfightConcentration.killShare],
  ["teamfightTimeShare", (m) => m.watchability.teamfightConcentration.timeShare],
  ["hotspotCount", (m) => m.watchability.hotspotCount],
  ["topHotspotShare", (m) => m.watchability.topHotspotShare],
  ["splitLanePairs", (m) => m.watchability.splitLane.simultaneousPairs],
  ["splitLaneOverlapSec", (m) => m.watchability.splitLane.overlapSec],
  ["killLeadSwings", (m) => m.watchability.leadSwings.killLeadSwings],
  ["goldLeadSwings", (m) => m.watchability.leadSwings.goldLeadSwings],
  ["objectiveSwings", (m) => m.watchability.leadSwings.objectiveSwings],
  ["largestGoldComeback", (m) => m.watchability.leadSwings.largestGoldComeback],
  ["largestKillComeback", (m) => m.watchability.leadSwings.largestKillComeback],
  ["maxGoldLead", (m) => m.watchability.leadSwings.maxGoldLead],
  ["finalGoldDiff", (m) => m.watchability.leadSwings.finalGoldDiff],
  ["towerDiveDeaths", (m) => m.watchability.overextension.towerDiveDeaths],
  ["enemyHalfDeaths", (m) => m.watchability.overextension.enemyHalfDeaths],
  ["structureExecutedDeaths", (m) => m.watchability.overextension.structureExecutedDeaths],
  ["cameraEventsPerMin", (m) => m.watchability.cameraInterest.eventsPerMin],
  ["cameraEventsPerActionWindow", (m) => m.watchability.cameraInterest.eventsPerActionWindow],
  ["cameraKillWindowShare", (m) => m.watchability.cameraInterest.killWindowShare],
  ["goalChanges", (m) => m.ai.goalChanges],
  ["goalChangesPerMin", (m) => m.ai.goalChangesPerMin],
  ["goalChangesPerTeamPerMin", (m) => m.ai.goalChangesPerTeamPerMin],
  ["assignmentChanges", (m) => m.ai.assignmentChanges],
  ["assignmentChangesPerChampMin", (m) => m.ai.assignmentChangesPerChampMin],
  ["recallStarts", (m) => m.ai.recallStarts],
  ["recallCompletes", (m) => m.ai.recallCompletes],
  ["recallInterrupted", (m) => m.ai.recallInterrupted],
  ["retreats", (m) => m.ai.retreats],
  ["coachCalls", (m) => m.ai.coachCalls],
  ["traceEntries", (m) => m.ai.traceEntries],
  ["tracePerMin", (m) => m.ai.tracePerMin],
  ["uniqueReasons", (m) => m.ai.uniqueReasons],
  ["scoredEntriesShare", (m) => m.ai.scoredEntriesShare],
  ["gankAssignments", (m) => m.ai.gankAssignments],
  ["jungleObjectiveEvents", (m) => m.ai.jungleObjectiveEvents],
  ["ms", (m) => m.sim.ms],
  ["eventCount", (m) => m.sim.eventCount],
  ["frameCount", (m) => m.sim.frameCount],
  ["renderFrameCount", (m) => m.sim.renderFrameCount],
  ["tickCount", (m) => m.sim.tickCount],
];

export function aggregateQualityReports(matches: readonly SpectatorQualityMatchReport[]): SpectatorQualityAggregate {
  const n = matches.length;
  const winners = { blue: 0, red: 0, draw: 0, none: 0 };
  for (const m of matches) {
    if (m.winner === "blue" || m.winner === "red" || m.winner === "draw") winners[m.winner] += 1;
    else winners.none += 1;
  }
  const endedCount = matches.filter((m) => m.ended).length;
  const nexusEnds = matches.filter((m) => m.endReason === "nexus").length;
  const hardCapEnds = matches.filter((m) => m.endReason.startsWith("hard_cap")).length;
  const digests = new Set(matches.map((m) => m.digest).filter((d) => d.length > 0));
  const metrics: Record<string, StatSummary> = {};
  for (const [key, get] of METRIC_GETTERS) {
    const values: number[] = [];
    for (const m of matches) {
      const v = get(m);
      if (v !== null && Number.isFinite(v)) values.push(v);
    }
    metrics[key] = summarizeNumbers(values);
  }
  const rate = (pred: (m: SpectatorQualityMatchReport) => boolean): number =>
    round(safeDiv(matches.filter(pred).length, n), 3);
  return {
    matchCount: n,
    winners,
    endedCount,
    nexusEnds,
    nexusEndRate: rate((m) => m.endReason === "nexus"),
    hardCapEnds,
    hardCapRate: rate((m) => m.endReason.startsWith("hard_cap")),
    uniqueDigests: digests.size,
    digestUnique: n === 0 || (digests.size === n && matches.every((m) => m.digest.length > 0)),
    metrics,
    rates: {
      multiChampionFightMatchRate: rate((m) => m.watchability.multiChampionFights >= 1),
      teamfightMatchRate: rate((m) => m.watchability.teamfights >= 1),
      splitLaneMatchRate: rate((m) => m.watchability.splitLane.simultaneousPairs >= 1),
      goldLeadSwingMatchRate: rate((m) => m.watchability.leadSwings.goldLeadSwings >= 1),
      comebackMatchRate: rate(
        (m) => m.watchability.leadSwings.largestGoldComeback >= ACTION_WINDOW_DEFAULTS.comebackGoldThreshold,
      ),
    },
  };
}

function check(
  id: string,
  label: string,
  actual: string,
  target: string,
  pass: boolean,
): QualityCheck {
  return { id, label, actual, target, pass: Boolean(pass) };
}

export function evaluateSpectatorQuality(
  aggregate: SpectatorQualityAggregate,
  options: { framesExpected?: boolean } = {},
): QualityCheck[] {
  const th = SPECTATOR_QUALITY_THRESHOLDS;
  const m = aggregate.metrics;
  const median = (key: string): number | null => m[key]?.median ?? null;
  const p90 = (key: string): number | null => m[key]?.p90 ?? null;
  const min = (key: string): number | null => m[key]?.min ?? null;
  const max = (key: string): number | null => m[key]?.max ?? null;
  const framesExpected = options.framesExpected ?? th.framesCollected;
  const durMed = median("durationMin");
  const kpmMed = median("killsPerMin");
  const goalChurn = median("goalChangesPerTeamPerMin");
  const assignChurn = median("assignmentChangesPerChampMin");
  const simMed = median("ms");
  const simP90 = p90("ms");
  const traceMed = median("tracePerMin");
  const firstKillMed = median("firstKillT");
  const firstTowerMed = median("firstTowerT");
  const minMaxLevel = min("maxLevel");
  const frameMin = min("frameCount");
  const renderMin = min("renderFrameCount");
  const topHotspot = median("topHotspotShare");

  return [
    check(
      "all_matches_ended",
      "All matches reach an end state",
      `${aggregate.endedCount}/${aggregate.matchCount}`,
      "all matches ended",
      th.allMatchesEnded ? aggregate.matchCount > 0 && aggregate.endedCount === aggregate.matchCount : true,
    ),
    check(
      "nexus_end_rate",
      "Matches end through a nexus kill (not mostly hard cap)",
      `${(aggregate.nexusEndRate * 100).toFixed(1)}% (${aggregate.nexusEnds}/${aggregate.matchCount})`,
      `>= ${(th.nexusEndRateMin * 100).toFixed(0)}%`,
      aggregate.nexusEndRate >= th.nexusEndRateMin,
    ),
    check(
      "hard_cap_rate",
      "Hard-cap endings stay rare",
      `${(aggregate.hardCapRate * 100).toFixed(1)}% (${aggregate.hardCapEnds}/${aggregate.matchCount})`,
      `<= ${(th.hardCapRateMax * 100).toFixed(0)}%`,
      aggregate.hardCapRate <= th.hardCapRateMax,
    ),
    check(
      "median_duration",
      "Median match duration sits in the broadcast window",
      `${durMed ?? "n/a"} min`,
      `${th.medianDurationMinRange[0]}-${th.medianDurationMinRange[1]} min`,
      durMed !== null && durMed >= th.medianDurationMinRange[0] && durMed <= th.medianDurationMinRange[1],
    ),
    check(
      "median_kills_per_min",
      "Kill pace is readable (not passive, not a brawl)",
      `${kpmMed ?? "n/a"} kills/min`,
      `${th.medianKillsPerMinRange[0]}-${th.medianKillsPerMinRange[1]} kills/min`,
      kpmMed !== null && kpmMed >= th.medianKillsPerMinRange[0] && kpmMed <= th.medianKillsPerMinRange[1],
    ),
    check(
      "median_first_kill",
      "First blood arrives before the early game drags",
      firstKillMed === null ? "no kills" : `${Math.round(firstKillMed)} s`,
      `<= ${th.medianFirstKillSecMax} s`,
      firstKillMed !== null && firstKillMed <= th.medianFirstKillSecMax,
    ),
    check(
      "median_first_tower",
      "First tower falls at a reasonable pace",
      firstTowerMed === null ? "no towers" : `${Math.round(firstTowerMed)} s`,
      `<= ${th.medianFirstTowerSecMax} s`,
      firstTowerMed !== null && firstTowerMed <= th.medianFirstTowerSecMax,
    ),
    check(
      "max_level",
      "Every match reaches the level 8+ power spike",
      `min maxLevel=${minMaxLevel ?? "n/a"}`,
      `>= ${th.minMatchMaxLevel}`,
      minMaxLevel !== null && minMaxLevel >= th.minMatchMaxLevel,
    ),
    check(
      "action_windows",
      "Enough distinct combat windows per match",
      `median ${median("actionWindows") ?? "n/a"}`,
      `>= ${th.medianActionWindowsMin}`,
      (median("actionWindows") ?? 0) >= th.medianActionWindowsMin,
    ),
    check(
      "action_window_cadence",
      "Combat windows arrive regularly per 10 minutes",
      `median ${median("actionWindowsPer10Min") ?? "n/a"} / 10 min`,
      `>= ${th.medianActionWindowsPer10MinMin} / 10 min`,
      (median("actionWindowsPer10Min") ?? 0) >= th.medianActionWindowsPer10MinMin,
    ),
    check(
      "dead_time_ratio",
      "Dead time (uncovered stretches with 5 s pad) stays bounded",
      `median ${((median("deadTimeRatio") ?? 0) * 100).toFixed(1)}%`,
      `<= ${(th.medianDeadTimeRatioMax * 100).toFixed(0)}%`,
      (median("deadTimeRatio") ?? 1) <= th.medianDeadTimeRatioMax,
    ),
    check(
      "multi_champion_fights",
      "Multi-champion fights (>=4 champs) occur consistently",
      `median ${median("multiChampionFights") ?? "n/a"}`,
      `>= ${th.medianMultiChampionFightsMin}`,
      (median("multiChampionFights") ?? 0) >= th.medianMultiChampionFightsMin,
    ),
    check(
      "teamfight_matches",
      "At least some matches produce a full teamfight (>=6 champs)",
      `${(aggregate.rates.teamfightMatchRate * 100).toFixed(1)}% of matches`,
      `>= ${(th.teamfightMatchRateMin * 100).toFixed(0)}%`,
      aggregate.rates.teamfightMatchRate >= th.teamfightMatchRateMin,
    ),
    check(
      "split_lane_action",
      "Simultaneous separate-location action creates camera tension",
      `${(aggregate.rates.splitLaneMatchRate * 100).toFixed(1)}% of matches`,
      `>= ${(th.splitLaneMatchRateMin * 100).toFixed(0)}%`,
      aggregate.rates.splitLaneMatchRate >= th.splitLaneMatchRateMin,
    ),
    check(
      "gold_lead_swings",
      "Gold lead flips beyond 500g in a healthy share of matches",
      `${(aggregate.rates.goldLeadSwingMatchRate * 100).toFixed(1)}% of matches`,
      `>= ${(th.goldLeadSwingMatchRateMin * 100).toFixed(0)}%`,
      aggregate.rates.goldLeadSwingMatchRate >= th.goldLeadSwingMatchRateMin,
    ),
    check(
      "trace_richness",
      "AI trace is populated enough to explain decisions",
      `median ${traceMed ?? "n/a"} entries/min`,
      `>= ${th.medianTracePerMinMin} entries/min`,
      (traceMed ?? 0) >= th.medianTracePerMinMin,
    ),
    check(
      "goal_churn",
      "Team goals do not thrash every few seconds",
      `median ${goalChurn ?? "n/a"} / team / min`,
      `<= ${th.goalChangesPerTeamPerMinMax} / team / min`,
      goalChurn !== null && goalChurn <= th.goalChangesPerTeamPerMinMax,
    ),
    check(
      "assignment_churn",
      "Per-champion job assignments stay readable",
      `median ${assignChurn ?? "n/a"} / champ / min`,
      `<= ${th.assignmentChangesPerChampMinMax} / champ / min`,
      assignChurn !== null && assignChurn <= th.assignmentChangesPerChampMinMax,
    ),
    check(
      "digest_uniqueness",
      "Every seed produces a unique deterministic digest",
      `${aggregate.uniqueDigests}/${aggregate.matchCount} unique`,
      `all unique`,
      th.allDigestsUnique ? aggregate.digestUnique : true,
    ),
    check(
      "sim_performance",
      "Batch simulation stays interactive",
      `median ${simMed ?? "n/a"} ms, p90 ${simP90 ?? "n/a"} ms`,
      `median <= ${th.medianSimMsMax} ms, p90 <= ${th.p90SimMsMax} ms`,
      simMed !== null && simP90 !== null && simMed <= th.medianSimMsMax && simP90 <= th.p90SimMsMax,
    ),
    check(
      "frames_collected",
      "HUD/render frames are available when requested",
      framesExpected
        ? `frames min=${frameMin ?? "n/a"}, renderFrames min=${renderMin ?? "n/a"}`
        : "skipped (--no-frames)",
      framesExpected ? "frame & renderFrame counts > 0" : "n/a",
      framesExpected ? (frameMin ?? 0) > 0 && (renderMin ?? 0) > 0 : true,
    ),
    check(
      "hotspot_focus",
      "Action is spread enough that hotspots are not one static lane",
      topHotspot === null ? "n/a" : `median top hotspot ${(topHotspot * 100).toFixed(1)}%`,
      `<= ${(th.topHotspotShareMax * 100).toFixed(0)}%`,
      topHotspot === null || topHotspot <= th.topHotspotShareMax,
    ),
  ];
}

export function buildSpectatorQualityReport(options: {
  seeds: number[];
  seedBase: number;
  seedStep: number;
  frames: boolean;
  bluePicks: string[];
  redPicks: string[];
  matches: SpectatorQualityMatchReport[];
}): SpectatorQualityReport {
  const aggregate = aggregateQualityReports(options.matches);
  const checks = evaluateSpectatorQuality(aggregate, { framesExpected: options.frames });
  return {
    config: {
      seeds: options.seeds,
      seedBase: options.seedBase,
      seedStep: options.seedStep,
      frames: options.frames,
      bluePicks: options.bluePicks,
      redPicks: options.redPicks,
    },
    matches: options.matches,
    aggregate,
    checks,
    passed: checks.every((c) => c.pass),
  };
}

// ---------------------------------------------------------------------------
// Human-readable summary
// ---------------------------------------------------------------------------

function fmtClock(t: number | null): string {
  if (t === null) return "-";
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function fmt(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined) return "n/a";
  return Number(n).toFixed(digits);
}

export function formatHumanSummary(report: SpectatorQualityReport): string {
  const lines: string[] = [];
  const agg = report.aggregate;
  const m = agg.metrics;
  lines.push("MOBA Exhibition — Spectator / Watchability Quality Report");
  lines.push(
    `seeds=${report.config.seeds.length} base=${report.config.seedBase} step=${report.config.seedStep} frames=${report.config.frames ? "on" : "off"} ` +
      `blue=[${report.config.bluePicks.join(",")}] red=[${report.config.redPicks.join(",")}]`,
  );
  lines.push("");
  lines.push(
    "Match  Seed       Winner End          Dur   K/min Towers 1stK  1stT  MaxLv ActWin Dead% Multi TF Split Swings Trace/m  ms",
  );
  for (let i = 0; i < report.matches.length; i++) {
    const r = report.matches[i]!;
    const w = r.watchability;
    lines.push(
      [
        String(i + 1).padEnd(5),
        String(r.seed).padEnd(10),
        String(r.winner).padEnd(6),
        String(r.endReason).padEnd(12),
        `${fmt(r.durationMin, 1)}m`.padEnd(5),
        fmt(r.pacing.killsPerMin, 1).padEnd(5),
        String(r.pacing.towerKills).padEnd(6),
        fmtClock(r.pacing.firstKillT).padEnd(5),
        fmtClock(r.pacing.firstTowerT).padEnd(5),
        String(r.pacing.maxLevel).padEnd(6),
        String(w.actionWindows).padEnd(6),
        `${Math.round(w.deadTimeRatio * 100)}%`.padEnd(5),
        String(w.multiChampionFights).padEnd(5),
        String(w.teamfights).padEnd(2),
        String(w.splitLane.simultaneousPairs).padEnd(5),
        `${w.leadSwings.goldLeadSwings}/${w.leadSwings.killLeadSwings}/${w.leadSwings.objectiveSwings}`.padEnd(7),
        fmt(r.ai.tracePerMin, 1).padEnd(7),
        fmt(r.sim.ms, 0),
      ].join(" "),
    );
  }
  lines.push("");
  lines.push(
    `Aggregate (N=${agg.matchCount}): ended=${agg.endedCount}/${agg.matchCount} nexus=${agg.nexusEnds} (${(agg.nexusEndRate * 100).toFixed(0)}%) ` +
      `hardCap=${agg.hardCapEnds} uniqueDigests=${agg.uniqueDigests}/${agg.matchCount} winners=B${agg.winners.blue}/R${agg.winners.red}/D${agg.winners.draw}`,
  );
  const statLine = (key: string, label: string, digits = 2): string => {
    const s = m[key];
    if (!s) return `${label}=n/a`;
    return `${label} min/med/p90/max=${fmt(s.min, digits)}/${fmt(s.median, digits)}/${fmt(s.p90, digits)}/${fmt(s.max, digits)}`;
  };
  lines.push(statLine("durationMin", "durationMin"));
  lines.push(statLine("killsPerMin", "kills/min"));
  lines.push(statLine("firstKillT", "firstKillSec", 0));
  lines.push(statLine("firstTowerT", "firstTowerSec", 0));
  lines.push(statLine("maxLevel", "maxLevel", 0));
  lines.push(statLine("actionWindows", "actionWindows", 1));
  lines.push(statLine("actionWindowsPer10Min", "actionWin/10m", 2));
  lines.push(statLine("deadTimeRatio", "deadTimeRatio", 3));
  lines.push(statLine("longestDeadStretchSec", "longestDeadSec", 1));
  lines.push(statLine("multiChampionFights", "multiChampFights", 1));
  lines.push(statLine("teamfights", "teamfights(6+)", 1));
  lines.push(statLine("teamfightEventShare", "teamfightEventShare", 3));
  lines.push(statLine("splitLanePairs", "splitLanePairs", 1));
  lines.push(statLine("goldLeadSwings", "goldLeadSwings", 1));
  lines.push(statLine("largestGoldComeback", "largestGoldComeback", 0));
  lines.push(statLine("towerDiveDeaths", "towerDiveDeaths", 1));
  lines.push(statLine("goalChangesPerTeamPerMin", "goalChanges/team/min", 2));
  lines.push(statLine("assignmentChangesPerChampMin", "assignments/champ/min", 2));
  lines.push(statLine("tracePerMin", "traceEntries/min", 1));
  lines.push(statLine("eventCount", "events", 0));
  lines.push(statLine("frameCount", "frames", 0));
  lines.push(statLine("renderFrameCount", "renderFrames", 0));
  lines.push(statLine("ms", "simMs", 0));
  lines.push(
    `Rates: multiChampFightMatches=${(agg.rates.multiChampionFightMatchRate * 100).toFixed(0)}% ` +
      `teamfightMatches=${(agg.rates.teamfightMatchRate * 100).toFixed(0)}% ` +
      `splitLaneMatches=${(agg.rates.splitLaneMatchRate * 100).toFixed(0)}% ` +
      `goldSwingMatches=${(agg.rates.goldLeadSwingMatchRate * 100).toFixed(0)}% ` +
      `comebackMatches=${(agg.rates.comebackMatchRate * 100).toFixed(0)}%`,
  );
  lines.push("");
  lines.push("Quality checks:");
  for (const c of report.checks) {
    lines.push(`  [${c.pass ? "PASS" : "FAIL"}] ${c.id}: ${c.actual} (target ${c.target}) — ${c.label}`);
  }
  const passed = report.checks.filter((c) => c.pass).length;
  lines.push("");
  lines.push(`Overall: ${report.passed ? "PASS" : "FAIL"} (${passed}/${report.checks.length} checks)`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

interface CliOptions {
  seeds: number;
  seedBase: number;
  seedStep: number;
  bluePicks: string[];
  redPicks: string[];
  frames: boolean;
  json: boolean;
  strict: boolean;
  out: string | null;
  configPath: string | null;
  hardCap: number | null;
}

function parsePicks(raw: string | undefined, fallback: readonly string[]): string[] {
  if (!raw) return [...fallback];
  const picks = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return picks.length === 5 ? picks : [...fallback];
}

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  return process.argv[i + 1];
}

function intArg(name: string, fallback: number, min = 1): number {
  const raw = argValue(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
}

function parseCli(): CliOptions {
  const seeds = intArg("seeds", 8);
  const seedBase = intArg("seed-base", 1_000_000, 0);
  const seedStep = intArg("seed-step", 7919, 0);
  const frames = !process.argv.includes("--no-frames");
  const hardCapRaw = argValue("hard-cap");
  const hardCap = hardCapRaw !== undefined && Number.isFinite(Number(hardCapRaw)) && Number(hardCapRaw) > 0
    ? Math.floor(Number(hardCapRaw))
    : null;
  return {
    seeds,
    seedBase,
    seedStep,
    bluePicks: parsePicks(argValue("blue-picks"), DEFAULT_BLUE_PICKS),
    redPicks: parsePicks(argValue("red-picks"), DEFAULT_RED_PICKS),
    frames,
    json: process.argv.includes("--json"),
    strict: process.argv.includes("--strict"),
    out: argValue("out") ?? null,
    configPath: argValue("config") ?? null,
    hardCap,
  };
}

function loadConfigFile(path: string | null): Partial<MobaConfig> {
  if (!path) return {};
  const raw = JSON.parse(readFileSync(resolve(path), "utf8")) as unknown;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`--config must point to a JSON object: ${path}`);
  }
  return raw as Partial<MobaConfig>;
}

function runCli(): void {
  const cli = parseCli();
  const configFile = loadConfigFile(cli.configPath);
  const fileBlue = Array.isArray(configFile.blue?.picks) && configFile.blue!.picks.length === 5 ? configFile.blue!.picks : cli.bluePicks;
  const fileRed = Array.isArray(configFile.red?.picks) && configFile.red!.picks.length === 5 ? configFile.red!.picks : cli.redPicks;
  const bluePicks = argValue("blue-picks") !== undefined ? cli.bluePicks : fileBlue;
  const redPicks = argValue("red-picks") !== undefined ? cli.redPicks : fileRed;

  const seeds: number[] = [];
  const matches: SpectatorQualityMatchReport[] = [];
  for (let i = 1; i <= cli.seeds; i++) {
    const seed = (cli.seedBase + i * cli.seedStep) >>> 0;
    seeds.push(seed);
    const base = defaultMobaConfig(seed);
    const config: MobaConfig = {
      ...base,
      ...configFile,
      seed,
      ai_trace: true,
      blue: { ...base.blue, ...(configFile.blue ?? {}), picks: [...bluePicks] },
      red: { ...base.red, ...(configFile.red ?? {}), picks: [...redPicks] },
      ...(cli.hardCap !== null
        ? { constants: { ...(configFile.constants ?? {}), hardCap: cli.hardCap } }
        : configFile.constants
          ? { constants: { ...configFile.constants } }
          : {}),
    };
    const t0 = performance.now();
    const result = simulateMoba(config, cli.frames ? {} : { noFrames: true });
    const ms = performance.now() - t0;
    matches.push(analyzeMobaResult(seed, result, ms));
  }

  const report = buildSpectatorQualityReport({
    seeds,
    seedBase: cli.seedBase,
    seedStep: cli.seedStep,
    frames: cli.frames,
    bluePicks,
    redPicks,
    matches,
  });

  if (cli.out) {
    const target = resolve(cli.out);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  if (cli.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatHumanSummary(report)}\n`);
    if (cli.out) process.stdout.write(`Report written to ${resolve(cli.out)}\n`);
  }
  if (cli.strict && !report.passed) {
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  runCli();
}
