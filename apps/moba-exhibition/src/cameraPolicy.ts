/**
 * MOBA Exhibition — deterministic spectator camera policy.
 *
 * Pure, DOM-free module shared by the action camera (16:9 dynamic framing) and
 * the full-map focus pointer. It turns a MobaFrame plus a time-windowed event
 * slice into a scored focus target, an adaptive zoom, hysteresis/cut decisions
 * and a smoothed camera state.
 *
 * The module is intentionally independent of React/Canvas and of wall-clock
 * time: every output is a deterministic function of (previous state, input,
 * config). See apps/moba-exhibition/docs/camera-action-focus.md for the
 * research rationale and integration notes.
 *
 * Public API (kept intentionally small):
 *   - stepCamera(prev, input, config?) -> next CameraState
 *   - computeCameraPath(frames, events, config?) -> CameraState[] (one per frame)
 *   - cameraViewRect(state, config?) -> visible world rect / full-map rect
 */
import { pointVisible, type MobaCampFrame } from "@sim/moba/index";
import { teamSight, type Sight } from "./stage/sight";
import type {
  CampArchetype,
  MobaChampionFrame,
  MobaEvent,
  MobaFrame,
  MobaStructureFrame,
  MobaTeam,
} from "@sim/moba/index";

export type MobaCameraMode = "action" | "full";

export type CameraFocusReason =
  | "nexus"
  | "multikill"
  | "objective"
  | "kill"
  | "fight"
  | "split_push"
  | "cluster"
  | "idle";

export type CameraTransition = "init" | "cut" | "snap" | "pan" | "hold";

/**
 * Tunable policy parameters. All distances are in map/world units (64×64 for
 * the exhibition map) and all times are in simulation seconds.
 *
 * `zoom` is a multiplier over the full-map width: at zoom 1 the full map width
 * is visible; at zoom 2 the visible world width is mapWidth / 2. For a 16:9
 * frame the visible world height is visibleWidth / aspect.
 */
export interface CameraPolicyConfig {
  mode: MobaCameraMode;
  /** The team whose fog is shown: nothing it cannot see steers the camera. */
  team: MobaTeam | null;
  mapWidth: number;
  mapHeight: number;
  /** World width by world height of the action view: 1, as the ground is foreshortened into 16:9. */
  aspect: number;
  /**
   * How much of the view panels cover, as fractions of it: the top, the bottom, and each side.
   * Fights are fitted into what is left and its centre holds the framed point. At the map edge the
   * clamp wins.
   */
  insets: { top: number; bottom: number; side: number };
  zoomMin: number;
  zoomMax: number;
  /** Exponential follow time constant for panning (seconds). */
  panTau: number;
  /** Maximum camera pan speed in world units per second. */
  maxPanSpeed: number;
  /** Exponential follow time constant for zoom changes (seconds). */
  zoomTau: number;
  /** Maximum zoom change in zoom-multiplier units per second. */
  maxZoomRate: number;
  /** Recent past event window used for action heat (seconds). */
  lookBack: number;
  /** Upcoming event window used for anticipation (seconds). */
  lookAhead: number;
  /** Exponential decay time constant for past events (seconds). */
  eventDecay: number;
  /** Maximum look-ahead offset in world units. */
  maxLead: number;
  /** Look-ahead time (seconds) multiplied by actor velocity. */
  lookAheadTime: number;
  /** Champions within this distance belong to the same spatial component. */
  clusterLinkRadius: number;
  /** Enemy pairs within this distance contribute engagement/fight heat. */
  engagementRadius: number;
  /** Events attach to every component with a member within this distance. */
  eventAttachRadius: number;
  /** Extra margin around the group bounding box when fitting zoom. */
  fitPadding: number;
  /** Minimum dwell time on a focus before a non-urgent switch (seconds). */
  minDwell: number;
  /** Absolute + relative score margin required to leave a held focus. */
  switchMargin: number;
  switchRatio: number;
  /** A challenger beating the held target by this much may bypass minDwell. */
  urgentSwitchMargin: number;
  /** Minimum time between hard cuts (seconds). */
  cutCooldown: number;
  /** How recent a major event must be to trigger its cut (seconds). */
  cutFreshness: number;
  /** How far before a major event the director may cut (seconds). */
  cutLead: number;
  /** Kills by the same champion within this window form a multikill. */
  multikillWindow: number;
  /** Action heat above which split-push weighting is fully suppressed. */
  quietThreshold: number;
  /** Overall scale for split-push weighting during quiet phases. */
  splitPushWeight: number;
  /** Single-step actor displacement above which movement is a teleport. */
  teleportDistance: number;
  /** Raw focus-target displacement above which the camera snaps. */
  snapDistance: number;
  /** Time gap above which smoothing is abandoned for a snap (seconds). */
  maxSmoothDt: number;
  /** Velocity smoothing time constant for actor tracks (seconds). */
  velocityTau: number;
  /** Actor speed clamp used for look-ahead (world units/second). */
  maxActorSpeed: number;
}

export const DEFAULT_CAMERA_POLICY: Readonly<CameraPolicyConfig> = Object.freeze({
  mode: "action",
  team: null,
  mapWidth: 64,
  mapHeight: 64,
  aspect: 1,
  insets: { top: 0, bottom: 0, side: 0 },
  zoomMin: 8 / 3,
  zoomMax: 62 / 15,
  panTau: 0.72,
  maxPanSpeed: 18,
  zoomTau: 0.55,
  maxZoomRate: 32 / 15,
  lookBack: 2.0,
  lookAhead: 0.75,
  eventDecay: 0.85,
  maxLead: 2.0,
  lookAheadTime: 0.35,
  clusterLinkRadius: 9.0,
  engagementRadius: 8.5,
  eventAttachRadius: 10.5,
  fitPadding: 1.35,
  minDwell: 1.5,
  switchMargin: 0.75,
  switchRatio: 0.15,
  urgentSwitchMargin: 3.0,
  cutCooldown: 3.0,
  cutFreshness: 1.0,
  cutLead: 0.35,
  multikillWindow: 10.0,
  quietThreshold: 4.5,
  splitPushWeight: 1.3,
  teleportDistance: 10.0,
  snapDistance: 14.0,
  maxSmoothDt: 2.0,
  velocityTau: 0.25,
  maxActorSpeed: 20,
});

export interface CameraInput {
  /** Simulation frame at the evaluated time. */
  frame: MobaFrame;
  /**
   * Events around `time`. Events outside the look-back/look-ahead window are
   * ignored for heat; for multikill cuts include at least `multikillWindow`
   * seconds of past events (computeCameraPath does this automatically).
   */
  events: readonly MobaEvent[];
  /** Evaluation time in seconds; defaults to frame.t. */
  time?: number;
  /** View mode for this step; defaults to config.mode, prev.mode, then "action". */
  mode?: MobaCameraMode;
}

export interface CameraTrack {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alive: boolean;
  recall: boolean;
}

export interface CameraState {
  mode: MobaCameraMode;
  /** Smoothed camera center (action) or focus pointer (full), in map/world units. */
  x: number;
  y: number;
  /** Smoothed zoom multiplier; always 1 in full-map mode. */
  zoom: number;
  /** Raw desired focus point (world units, already map/viewport clamped). */
  targetX: number;
  targetY: number;
  /** Raw desired zoom for this step (within zoomMin..zoomMax; 1 in full mode). */
  targetZoom: number;
  /** Stable candidate identity used for hysteresis. */
  focusKey: string;
  /** Member champion ids of the selected focus candidate (for continuity matching). */
  focusMembers: string[];
  /** The boss the selected champions are fighting, if any. */
  objective: CampArchetype | null;
  reason: CameraFocusReason;
  /** Selected focus candidate's action score. */
  score: number;
  /** True when this step was a hard cut for a fresh major event. */
  cut: boolean;
  /** True when this step snapped (teleport/large jump/mode change/time jump). */
  snap: boolean;
  /** Urgency flag: cut || snap. Use a hard transition this step. */
  urgent: boolean;
  transition: CameraTransition;
  /** Seconds the current focus key has been held (for minimum-dwell logic). */
  dwell: number;
  /** Seconds since the last cut, or null if no cut has happened yet. */
  sinceCut: number | null;
  time: number;
  tick: number;
  /** Bookkeeping for pure stepping (not needed by renderers). */
  lastCutTime: number;
  lastCutEventKey: string | null;
  lastCutEventTime: number;
  /** Per-champion position/velocity cache for look-ahead and teleport snap. */
  tracking: Record<string, CameraTrack>;
}

export interface CameraViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ActionEventKind =
  | "cast"
  | "hit"
  | "attack"
  | "attack_structure"
  | "kill"
  | "tower_destroyed"
  | "objective_killed"
  | "nexus_exposed"
  | "nexus_destroyed"
  | "generic";

interface ActionEvent {
  key: string;
  kind: ActionEventKind;
  x: number;
  y: number;
  /** Base weight before time decay/importance. */
  baseWeight: number;
  /** Effective weight after time decay, future anticipation and importance. */
  weight: number;
  time: number;
  seq: number;
  team: MobaTeam | null;
  multikill: boolean;
  /** 100 nexus destroyed, 90 nexus exposed, 85 multikill, 70 tower destroyed, 0 otherwise. */
  majorPriority: number;
  /** Champion ids involved, used to bias the participant centroid. */
  ids: string[];
}

interface RawCandidate {
  key: string;
  memberIds: string[];
  events: ActionEvent[];
}

interface PreparedCandidate {
  key: string;
  memberIds: string[];
  members: MobaChampionFrame[];
  events: ActionEvent[];
  targetX: number;
  targetY: number;
  targetZoom: number;
  eventHeat: number;
  engagement: number;
  actionHeat: number;
  mixed: boolean;
  lowHpBonus: number;
  objective: MobaCampFrame | null;
}

interface EvaluatedCandidate extends PreparedCandidate {
  score: number;
  splitBonus: number;
  reason: CameraFocusReason;
}

const EPS = 1e-9;

/** World units a framed champion or boss needs around its foot point: its art, and the name plate above. */
// Ground units: art is 0.75 as wide as ground and hides 4/3 as far up (cameraRig.ts).
const CHAMPION_ROOM = { side: 1.1, up: 4.7, down: 1.1 };
const BOSS_ROOM = { side: 1.9, up: 6.7, down: 2 };
/** Everyone knows of these wherever they happen. */
const PUBLIC_KINDS: ReadonlySet<ActionEventKind> = new Set(["tower_destroyed", "nexus_exposed", "nexus_destroyed"]);

const JOB_SPLIT_BIAS: Readonly<Record<string, number>> = Object.freeze({
  push: 1.0,
  split: 1.0,
  close: 1.15,
  gank: 0.35,
  defend: 0.25,
  farm: 0.12,
  group: 0.2,
  recall: 0,
  retreat: 0,
  none: 0.1,
});

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function finiteNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function stringVal(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function teamVal(v: unknown): MobaTeam | null {
  return v === "blue" || v === "red" ? v : null;
}

function enemyOf(team: MobaTeam): MobaTeam {
  return team === "blue" ? "red" : "blue";
}

function resolveConfig(overrides?: Partial<CameraPolicyConfig>): CameraPolicyConfig {
  const cfg: CameraPolicyConfig = { ...DEFAULT_CAMERA_POLICY, ...overrides };
  // Guard against degenerate overrides without changing normal behaviour.
  if (!(cfg.zoomMax >= cfg.zoomMin)) cfg.zoomMax = cfg.zoomMin;
  if (!(cfg.aspect > 0)) cfg.aspect = DEFAULT_CAMERA_POLICY.aspect;
  if (!(cfg.mapWidth > 0)) cfg.mapWidth = DEFAULT_CAMERA_POLICY.mapWidth;
  if (!(cfg.mapHeight > 0)) cfg.mapHeight = DEFAULT_CAMERA_POLICY.mapHeight;
  return cfg;
}

function makeEventKey(ev: MobaEvent): string {
  const seq = finiteNum(ev.seq);
  if (seq !== null) return `#${seq}`;
  const fields = [
    "type",
    "t",
    "tick",
    "unit_id",
    "source_id",
    "target_id",
    "victim_id",
    "killer_id",
    "structure_id",
    "nexus_team",
    "team",
    "skill",
    "x",
    "y",
    "caster_x",
    "caster_y",
    "target_x",
    "target_y",
    "source_x",
    "source_y",
  ];
  let out = "";
  for (const field of fields) {
    const value = ev[field];
    if (value !== undefined && value !== null) out += `${field}=${String(value)};`;
  }
  return out;
}

function locKey(x: number, y: number): string {
  return `${x.toFixed(2)},${y.toFixed(2)}`;
}

function detectMultikillKeys(
  events: readonly MobaEvent[],
  time: number,
  cfg: CameraPolicyConfig,
): Set<string> {
  const horizon = Math.max(cfg.lookAhead, cfg.cutLead);
  const kills: Array<{ key: string; t: number; seq: number; killer: string }> = [];
  for (const ev of events) {
    if (ev.type !== "champion_killed") continue;
    const t = finiteNum(ev.t);
    if (t === null) continue;
    if (t < time - cfg.multikillWindow - 1e-6 || t > time + horizon + 1e-6) continue;
    const killer = stringVal(ev.killer_id);
    if (!killer) continue;
    const killerKind = stringVal(ev.killer_kind);
    if (killerKind !== null && killerKind !== "champion") continue;
    const seq = finiteNum(ev.seq) ?? 0;
    kills.push({ key: makeEventKey(ev), t, seq, killer });
  }
  kills.sort(
    (a, b) => a.t - b.t || a.seq - b.seq || compareStrings(a.key, b.key),
  );
  const out = new Set<string>();
  for (let i = 0; i < kills.length; i++) {
    const cur = kills[i];
    if (!cur) continue;
    let count = 1;
    for (let j = i - 1; j >= 0; j--) {
      const prev = kills[j];
      if (!prev) continue;
      if (cur.t - prev.t > cfg.multikillWindow + 1e-9) break;
      if (prev.killer === cur.killer) count++;
    }
    if (count >= 2) out.add(cur.key);
  }
  return out;
}

interface ParsedEvent {
  kind: ActionEventKind;
  x: number;
  y: number;
  baseWeight: number;
  team: MobaTeam | null;
  multikill: boolean;
  majorPriority: number;
  ids: string[];
}

function parseActionEvent(
  ev: MobaEvent,
  frame: MobaFrame,
  champById: Map<string, MobaChampionFrame>,
  structureById: Map<string, MobaStructureFrame>,
  multikillKeys: Set<string>,
): ParsedEvent | null {
  const type = typeof ev.type === "string" ? ev.type : "";
  const explicitX = finiteNum(ev.x);
  const explicitY = finiteNum(ev.y);
  const explicitPos =
    explicitX !== null && explicitY !== null ? { x: explicitX, y: explicitY } : null;

  const champPos = (id: unknown): { x: number; y: number } | null => {
    const sid = stringVal(id);
    if (!sid) return null;
    const champ = champById.get(sid);
    return champ ? { x: champ.x, y: champ.y } : null;
  };
  const structurePos = (id: unknown): { x: number; y: number } | null => {
    const sid = stringVal(id);
    if (!sid) return null;
    const structure = structureById.get(sid);
    return structure ? { x: structure.x, y: structure.y } : null;
  };
  const nexusPos = (team: MobaTeam | null): { x: number; y: number } | null => {
    if (!team) return null;
    const nexus = frame.structures.find((s) => s.kind === "nexus" && s.team === team);
    return nexus ? { x: nexus.x, y: nexus.y } : null;
  };

  if (type === "ability_cast") {
    const casterId = stringVal(ev.unit_id);
    const caster = casterId ? champById.get(casterId) : undefined;
    const casterX = finiteNum(ev.caster_x);
    const casterY = finiteNum(ev.caster_y);
    const pos =
      (casterX !== null && casterY !== null ? { x: casterX, y: casterY } : null) ??
      (caster ? { x: caster.x, y: caster.y } : null) ??
      explicitPos;
    if (!pos) return null;
    const skill = stringVal(ev.skill) ?? stringVal(ev.skill_id) ?? "";
    const ids: string[] = [];
    if (casterId) ids.push(casterId);
    const targetId = stringVal(ev.target_id);
    if (targetId && champById.has(targetId)) ids.push(targetId);
    return {
      kind: "cast",
      x: pos.x,
      y: pos.y,
      baseWeight: skill === "R" ? 2.4 : 1.15,
      team: teamVal(ev.team) ?? caster?.team ?? null,
      multikill: false,
      majorPriority: 0,
      ids,
    };
  }

  if (type === "ability_hit") {
    const targetKind = stringVal(ev.target_kind);
    if (targetKind === "minion" || targetKind === "structure") return null;
    const sourceId = stringVal(ev.source_id) ?? stringVal(ev.unit_id);
    const targetId = stringVal(ev.target_id);
    const pos = explicitPos ?? champPos(targetId) ?? champPos(sourceId);
    if (!pos) return null;
    const source = sourceId ? champById.get(sourceId) : undefined;
    const damage = finiteNum(ev.damage) ?? 0;
    const cc = Array.isArray(ev.cc) ? ev.cc.length : typeof ev.cc === "string" && ev.cc.length > 0 ? 1 : 0;
    const ids: string[] = [];
    if (sourceId) ids.push(sourceId);
    if (targetId && champById.has(targetId)) ids.push(targetId);
    return {
      kind: "hit",
      x: pos.x,
      y: pos.y,
      baseWeight: 0.5 + clamp(damage / 250, 0, 2.0) + (cc > 0 ? 0.45 : 0),
      team: teamVal(ev.source_team) ?? teamVal(ev.team) ?? source?.team ?? null,
      multikill: false,
      majorPriority: 0,
      ids,
    };
  }

  if (type === "basic_attack") {
    const unitId = stringVal(ev.unit_id);
    const targetId = stringVal(ev.target_id);
    let targetKind = stringVal(ev.target_kind);
    if (targetKind === null && targetId) {
      if (champById.has(targetId)) targetKind = "champion";
      else if (structureById.has(targetId)) targetKind = "structure";
      else targetKind = "minion";
    }
    const targetX = finiteNum(ev.target_x);
    const targetY = finiteNum(ev.target_y);
    const sourceX = finiteNum(ev.source_x);
    const sourceY = finiteNum(ev.source_y);
    const targetPos = targetX !== null && targetY !== null ? { x: targetX, y: targetY } : null;
    const sourcePos = sourceX !== null && sourceY !== null ? { x: sourceX, y: sourceY } : null;
    const pos =
      targetPos ??
      (targetKind === "structure" ? structurePos(targetId) : null) ??
      (targetKind === "champion" ? champPos(targetId) : null) ??
      sourcePos ??
      champPos(unitId) ??
      explicitPos;
    if (!pos) return null;
    const unit = unitId ? champById.get(unitId) : undefined;
    const damage = finiteNum(ev.damage) ?? 0;
    const crit = ev.crit === true;
    const ids: string[] = [];
    if (unitId) ids.push(unitId);
    if (targetId && champById.has(targetId)) ids.push(targetId);
    if (targetKind === "structure") {
      return {
        kind: "attack_structure",
        x: pos.x,
        y: pos.y,
        baseWeight: 0.85 + clamp(damage / 250, 0, 1.0),
        team: teamVal(ev.team) ?? unit?.team ?? null,
        multikill: false,
        majorPriority: 0,
        ids,
      };
    }
    if (targetKind === "minion") {
      return {
        kind: "attack",
        x: pos.x,
        y: pos.y,
        baseWeight: 0.04,
        team: teamVal(ev.team) ?? unit?.team ?? null,
        multikill: false,
        majorPriority: 0,
        ids,
      };
    }
    return {
      kind: "attack",
      x: pos.x,
      y: pos.y,
      baseWeight: 0.55 + clamp(damage / 400, 0, 0.7) + (crit ? 0.15 : 0),
      team: teamVal(ev.team) ?? unit?.team ?? null,
      multikill: false,
      majorPriority: 0,
      ids,
    };
  }

  if (type === "champion_killed") {
    const victimId = stringVal(ev.victim_id) ?? stringVal(ev.target_id);
    const killerId = stringVal(ev.killer_id);
    const pos = explicitPos ?? champPos(victimId) ?? champPos(killerId);
    if (!pos) return null;
    const key = makeEventKey(ev);
    const multikill = multikillKeys.has(key);
    const ids: string[] = [];
    if (victimId) ids.push(victimId);
    if (killerId) ids.push(killerId);
    if (Array.isArray(ev.assists)) {
      for (const assist of ev.assists) {
        const id = stringVal(assist);
        if (id) ids.push(id);
      }
    }
    const killer = killerId ? champById.get(killerId) : undefined;
    return {
      kind: "kill",
      x: pos.x,
      y: pos.y,
      baseWeight: 7.0 + (multikill ? 3.0 : 0),
      team: teamVal(ev.killer_team) ?? killer?.team ?? null,
      multikill,
      majorPriority: multikill ? 85 : 0,
      ids,
    };
  }

  if (type === "objective_killed") {
    const pos = explicitPos;
    if (!pos) return null;
    const killerId = stringVal(ev.killer_id);
    const team = teamVal(ev.killer_team) ?? teamVal(ev.team);
    return {
      kind: "objective_killed",
      x: pos.x,
      y: pos.y,
      baseWeight: 8.5,
      team,
      multikill: false,
      majorPriority: 75,
      ids: killerId ? [killerId] : [],
    };
  }

  if (type === "structure_destroyed") {
    const structureId = stringVal(ev.structure_id);
    const pos = explicitPos ?? structurePos(structureId);
    if (!pos) return null;
    const kindField = stringVal(ev.structure_kind);
    const isNexus = kindField === "nexus";
    const tier = stringVal(ev.tier);
    const killerId = stringVal(ev.killer_id);
    return {
      kind: isNexus ? "nexus_destroyed" : "tower_destroyed",
      x: pos.x,
      y: pos.y,
      baseWeight: isNexus ? 16 : tier === "inner" ? 9.5 : 7.5,
      team: teamVal(ev.killer_team) ?? teamVal(ev.team),
      multikill: false,
      majorPriority: isNexus ? 100 : 70,
      ids: killerId ? [killerId] : [],
    };
  }

  if (type === "nexus_exposed") {
    const exposedTeam = teamVal(ev.team);
    const pos = explicitPos ?? nexusPos(exposedTeam);
    if (!pos) return null;
    return {
      kind: "nexus_exposed",
      x: pos.x,
      y: pos.y,
      baseWeight: 10,
      team: exposedTeam ? enemyOf(exposedTeam) : teamVal(ev.killer_team),
      multikill: false,
      majorPriority: 90,
      ids: [],
    };
  }

  if (type === "nexus_destroyed") {
    const nexusTeam = teamVal(ev.nexus_team) ?? teamVal(ev.team);
    const pos = explicitPos ?? nexusPos(nexusTeam);
    if (!pos) return null;
    const winner = teamVal(ev.winner);
    return {
      kind: "nexus_destroyed",
      x: pos.x,
      y: pos.y,
      baseWeight: 20,
      team: winner ?? (nexusTeam ? enemyOf(nexusTeam) : null),
      multikill: false,
      majorPriority: 100,
      ids: [],
    };
  }

  if (type === "tower_damage" || type === "structure_damage" || type === "objective_damage") {
    const structureId = stringVal(ev.structure_id);
    const pos = explicitPos ?? structurePos(structureId);
    if (!pos) return null;
    const damage = finiteNum(ev.damage) ?? 0;
    const unitId = stringVal(ev.unit_id);
    const unit = unitId ? champById.get(unitId) : undefined;
    return {
      kind: "attack_structure",
      x: pos.x,
      y: pos.y,
      baseWeight: 0.85 + clamp(damage / 300, 0, 1.5),
      team: teamVal(ev.team) ?? unit?.team ?? null,
      multikill: false,
      majorPriority: 0,
      ids: unitId ? [unitId] : [],
    };
  }

  // Generic attention events (custom windows): require coordinates + importance.
  const importance = finiteNum(ev.importance);
  if (importance !== null && importance > 0 && explicitPos) {
    const unitId = stringVal(ev.unit_id);
    return {
      kind: "generic",
      x: explicitPos.x,
      y: explicitPos.y,
      baseWeight: 0,
      team: teamVal(ev.team),
      multikill: false,
      majorPriority: 0,
      ids: unitId ? [unitId] : [],
    };
  }

  return null;
}

function normalizeActionEvents(
  frame: MobaFrame,
  time: number,
  events: readonly MobaEvent[],
  cfg: CameraPolicyConfig,
  champById: Map<string, MobaChampionFrame>,
  structureById: Map<string, MobaStructureFrame>,
  sight: Sight | null,
): ActionEvent[] {
  const multikillKeys = detectMultikillKeys(events, time, cfg);
  const actionStart = time - Math.max(cfg.lookBack, cfg.cutFreshness) - 1e-6;
  const actionEnd = time + Math.max(cfg.lookAhead, cfg.cutLead) + 1e-6;
  const out: ActionEvent[] = [];
  for (const ev of events) {
    const evTime = finiteNum(ev.t);
    if (evTime === null) continue;
    if (evTime < actionStart || evTime > actionEnd) continue;
    const parsed = parseActionEvent(ev, frame, champById, structureById, multikillKeys);
    if (!parsed) continue;
    if (sight && !PUBLIC_KINDS.has(parsed.kind)) {
      if (!pointVisible(sight.sources, parsed.x, parsed.y)) continue;
      // A cast lies on its caster, who may be gone from sight or not yet in it.
      if (parsed.kind === "cast" && parsed.team !== cfg.team && !champById.has(parsed.ids[0] ?? "")) continue;
    }
    let factor = 0;
    if (evTime <= time + 1e-9) {
      const age = Math.max(0, time - evTime);
      if (age <= cfg.lookBack + 1e-9) {
        factor = cfg.eventDecay > 0 ? Math.exp(-age / cfg.eventDecay) : 1;
      }
    } else {
      const lead = evTime - time;
      if (lead <= cfg.lookAhead + 1e-9) {
        factor = 0.85 * Math.max(0.35, 1 - (lead / Math.max(1e-6, cfg.lookAhead)) * 0.5);
      }
    }
    const importance = finiteNum(ev.importance);
    const baseWeight = parsed.baseWeight + (importance !== null ? Math.max(0, importance) : 0);
    const weight = baseWeight * factor;
    out.push({
      key: makeEventKey(ev),
      kind: parsed.kind,
      x: parsed.x,
      y: parsed.y,
      baseWeight,
      weight,
      time: evTime,
      seq: finiteNum(ev.seq) ?? 0,
      team: parsed.team,
      multikill: parsed.multikill,
      majorPriority: parsed.majorPriority,
      ids: parsed.ids,
    });
  }
  out.sort(
    (a, b) => a.time - b.time || a.seq - b.seq || compareStrings(a.key, b.key),
  );
  return out;
}

function computeTracking(
  prev: CameraState | null,
  frame: MobaFrame,
  time: number,
  cfg: CameraPolicyConfig,
): Record<string, CameraTrack> {
  const dt = prev ? time - prev.time : 0;
  const prevTracks = prev?.tracking;
  const champions = frame.champions.slice().sort((a, b) => compareStrings(a.id, b.id));
  const out: Record<string, CameraTrack> = {};
  for (const c of champions) {
    const prevTrack = prevTracks ? prevTracks[c.id] : undefined;
    let vx = prevTrack?.vx ?? 0;
    let vy = prevTrack?.vy ?? 0;
    if (prevTrack && dt > 0) {
      const dx = c.x - prevTrack.x;
      const dy = c.y - prevTrack.y;
      const jump = Math.hypot(dx, dy);
      const recalled = c.recall || prevTrack.recall;
      if (jump > cfg.teleportDistance + EPS && !recalled) {
        vx = 0;
        vy = 0;
      } else if (c.alive && prevTrack.alive && !recalled) {
        let rawVx = dx / dt;
        let rawVy = dy / dt;
        const speed = Math.hypot(rawVx, rawVy);
        if (speed > cfg.maxActorSpeed && speed > EPS) {
          const scale = cfg.maxActorSpeed / speed;
          rawVx *= scale;
          rawVy *= scale;
        }
        const alpha = 1 - Math.exp(-dt / Math.max(1e-3, cfg.velocityTau));
        vx = prevTrack.vx + (rawVx - prevTrack.vx) * alpha;
        vy = prevTrack.vy + (rawVy - prevTrack.vy) * alpha;
      } else if (!c.alive || c.recall) {
        vx = 0;
        vy = 0;
      }
    }
    if (!c.alive || c.recall) {
      vx = 0;
      vy = 0;
    }
    out[c.id] = {
      x: c.x,
      y: c.y,
      vx,
      vy,
      alive: c.alive,
      recall: c.recall,
    };
  }
  return out;
}

interface Component {
  index: number;
  ids: string[];
  members: MobaChampionFrame[];
}

function buildComponents(alive: MobaChampionFrame[], linkRadius: number): {
  components: Component[];
  componentByChampionId: Map<string, number>;
} {
  const n = alive.length;
  const parent: number[] = [];
  for (let i = 0; i < n; i++) parent.push(i);
  const find = (start: number): number => {
    let i = start;
    while ((parent[i] ?? i) !== i) {
      const p = parent[i] ?? i;
      parent[i] = parent[p] ?? p;
      i = p;
    }
    return i;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (ra < rb) parent[rb] = ra;
    else parent[ra] = rb;
  };
  for (let i = 0; i < n; i++) {
    const a = alive[i];
    if (!a) continue;
    for (let j = i + 1; j < n; j++) {
      const b = alive[j];
      if (!b) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) <= linkRadius + EPS) union(i, j);
    }
  }
  const byRoot = new Map<number, { ids: string[]; members: MobaChampionFrame[] }>();
  for (let i = 0; i < n; i++) {
    const champ = alive[i];
    if (!champ) continue;
    const root = find(i);
    let group = byRoot.get(root);
    if (!group) {
      group = { ids: [], members: [] };
      byRoot.set(root, group);
    }
    group.ids.push(champ.id);
    group.members.push(champ);
  }
  const rawComponents = [...byRoot.values()].map((g) => {
    g.ids.sort(compareStrings);
    g.members.sort((a, b) => compareStrings(a.id, b.id));
    return g;
  });
  rawComponents.sort((a, b) => compareStrings(a.ids.join(","), b.ids.join(",")));
  const components: Component[] = rawComponents.map((g, index) => ({
    index,
    ids: g.ids,
    members: g.members,
  }));
  const componentByChampionId = new Map<string, number>();
  for (const comp of components) {
    for (const id of comp.ids) componentByChampionId.set(id, comp.index);
  }
  return { components, componentByChampionId };
}

function clampFocusTarget(
  x: number,
  y: number,
  zoom: number,
  mode: MobaCameraMode,
  cfg: CameraPolicyConfig,
): { x: number; y: number } {
  if (mode === "full") {
    return {
      x: clamp(x, 0, cfg.mapWidth),
      y: clamp(y, 0, cfg.mapHeight),
    };
  }
  const visibleW = cfg.mapWidth / zoom;
  const visibleH = visibleW / cfg.aspect;
  const halfW = Math.min(cfg.mapWidth / 2, visibleW / 2);
  const halfH = Math.min(cfg.mapHeight / 2, visibleH / 2);
  return {
    x: clamp(x, halfW, cfg.mapWidth - halfW),
    y: clamp(y, halfH, cfg.mapHeight - halfH),
  };
}

function prepareCandidate(
  raw: RawCandidate,
  mode: MobaCameraMode,
  cfg: CameraPolicyConfig,
  aliveById: Map<string, MobaChampionFrame>,
  heatByChampion: Map<string, number>,
  tracks: Record<string, CameraTrack>,
  contested: readonly MobaCampFrame[],
): PreparedCandidate {
  const members: MobaChampionFrame[] = [];
  for (const id of raw.memberIds) {
    const champ = aliveById.get(id);
    if (champ) members.push(champ);
  }
  members.sort((a, b) => compareStrings(a.id, b.id));
  const events = raw.events.slice().sort(
    (a, b) => a.time - b.time || a.seq - b.seq || compareStrings(a.key, b.key),
  );

  let eventHeat = 0;
  for (const ev of events) eventHeat += ev.weight;

  // Weighted centroid over participants (involved champions pull slightly harder),
  // or over event anchors when an objective has no living champion nearby.
  let sumW = 0;
  let sumX = 0;
  let sumY = 0;
  for (const champ of members) {
    const w = 1 + Math.min(1.5, (heatByChampion.get(champ.id) ?? 0) * 0.25);
    sumW += w;
    sumX += champ.x * w;
    sumY += champ.y * w;
  }
  if (members.length === 0) {
    for (const ev of events) {
      const w = 1 + Math.min(2, Math.max(0, ev.weight) * 0.2);
      sumW += w;
      sumX += ev.x * w;
      sumY += ev.y * w;
    }
  }
  const centerX = sumW > EPS ? sumX / sumW : cfg.mapWidth / 2;
  const centerY = sumW > EPS ? sumY / sumW : cfg.mapHeight / 2;

  // Look-ahead: lead the centroid in the direction participants are moving.
  let vxSum = 0;
  let vySum = 0;
  for (const champ of members) {
    const track = tracks[champ.id];
    if (track) {
      vxSum += track.vx;
      vySum += track.vy;
    }
  }
  const memberCount = Math.max(1, members.length);
  const avgVx = vxSum / memberCount;
  const avgVy = vySum / memberCount;
  let leadX = 0;
  let leadY = 0;
  if (Math.hypot(avgVx, avgVy) >= 0.25) {
    leadX = avgVx * cfg.lookAheadTime;
    leadY = avgVy * cfg.lookAheadTime;
    const leadLen = Math.hypot(leadX, leadY);
    if (leadLen > cfg.maxLead && leadLen > EPS) {
      const scale = cfg.maxLead / leadLen;
      leadX *= scale;
      leadY *= scale;
    }
  }
  const focusRawX = centerX + leadX;
  const focusRawY = centerY + leadY;

  // Bounding box of every participant + attached action anchor, measured from
  // the led focus point so leading never pushes a participant out of frame.
  let maxDx = 0;
  let maxDy = 0;
  for (const champ of members) {
    maxDx = Math.max(maxDx, Math.abs(champ.x - focusRawX));
    maxDy = Math.max(maxDy, Math.abs(champ.y - focusRawY));
  }
  for (const ev of events) {
    maxDx = Math.max(maxDx, Math.abs(ev.x - focusRawX));
    maxDy = Math.max(maxDy, Math.abs(ev.y - focusRawY));
  }

  const { top, bottom, side } = cfg.insets;
  const freeW = 1 - 2 * side;
  const freeH = 1 - top - bottom;
  const hasContent = members.length > 0 || events.length > 0;
  let targetZoom = 1;
  if (mode !== "full") {
    if (!hasContent) {
      targetZoom = cfg.zoomMin;
    } else {
      const minRequiredW = cfg.mapWidth / cfg.zoomMax;
      const requiredW = Math.max(
        (2 * cfg.fitPadding * maxDx) / freeW,
        (2 * cfg.fitPadding * maxDy * cfg.aspect) / freeH,
        minRequiredW,
      );
      const rawZoom = cfg.mapWidth / Math.max(requiredW, 1e-6);
      targetZoom = clamp(rawZoom, cfg.zoomMin, cfg.zoomMax);
    }
  }

  let engagement = 0;
  const teams = new Set<MobaTeam>();
  for (let i = 0; i < members.length; i++) {
    const a = members[i];
    if (!a) continue;
    teams.add(a.team);
    for (let j = i + 1; j < members.length; j++) {
      const b = members[j];
      if (!b || a.team === b.team) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < cfg.engagementRadius) {
        engagement += 2.4 * (1 - d / cfg.engagementRadius);
      }
    }
  }
  let lowHpBonus = 0;
  for (const champ of members) {
    if (champ.maxHp > 0 && champ.hp / champ.maxHp <= 0.35) lowHpBonus += 0.2;
  }
  const mixed = teams.size > 1;
  const objective =
    contested.find((boss) => members.some((m) => Math.hypot(m.x - boss.x, m.y - boss.y) <= cfg.engagementRadius)) ?? null;

  // A team fight is shown whole, and so is a fight for a boss: everybody in it and the boss. Where
  // that does not fit even zoomed out, the centre of the fight stays.
  let focusX = focusRawX;
  let focusY = focusRawY;
  if (mode !== "full" && ((mixed && members.length >= 4) || objective)) {
    const rooms = members.map((m) => ({ at: m as { x: number; y: number }, room: CHAMPION_ROOM }));
    if (objective) rooms.push({ at: objective, room: BOSS_ROOM });
    const x0 = Math.min(...rooms.map(({ at, room }) => at.x - room.side));
    const x1 = Math.max(...rooms.map(({ at, room }) => at.x + room.side));
    const y0 = Math.min(...rooms.map(({ at, room }) => at.y - room.up));
    const y1 = Math.max(...rooms.map(({ at, room }) => at.y + room.down));
    const whole = cfg.mapWidth / Math.max((x1 - x0) / freeW, ((y1 - y0) * cfg.aspect) / freeH);
    targetZoom = clamp(Math.min(targetZoom, whole), cfg.zoomMin, cfg.zoomMax);
    const halfW = (cfg.mapWidth / targetZoom / 2) * freeW;
    const halfH = (cfg.mapWidth / targetZoom / cfg.aspect / 2) * freeH;
    // The bounds cross where the group is wider than the view; the centre lies between them either
    // way, so the focus does not jump as a fight grows past fitting.
    const between = (v: number, a: number, b: number) => clamp(v, Math.min(a, b), Math.max(a, b));
    focusX = between(focusX, x1 - halfW, x0 + halfW);
    focusY = between(focusY, y1 - halfH, y0 + halfH);
  }
  // The camera centres below the framed point where more is covered below than above.
  const shift = mode === "full" ? 0 : ((bottom - top) / 2) * (cfg.mapWidth / targetZoom / cfg.aspect);
  const target = clampFocusTarget(focusX, focusY + shift, targetZoom, mode, cfg);

  return {
    key: raw.key,
    memberIds: members.map((m) => m.id),
    members,
    events,
    targetX: target.x,
    targetY: target.y,
    targetZoom,
    eventHeat,
    engagement,
    actionHeat: eventHeat + engagement,
    mixed,
    lowHpBonus,
    objective,
  };
}

function splitPushBonus(
  prepared: PreparedCandidate,
  alive: readonly MobaChampionFrame[],
  frame: MobaFrame,
  quiet: number,
  cfg: CameraPolicyConfig,
): number {
  if (quiet <= 1e-6 || prepared.mixed || prepared.members.length === 0) return 0;
  const team = prepared.members[0]?.team;
  if (!team) return 0;
  const enemyStructures = frame.structures.filter((s) => s.alive && s.team !== team);
  let structurePressure = 0;
  for (const champ of prepared.members) {
    for (const structure of enemyStructures) {
      const d = Math.hypot(champ.x - structure.x, champ.y - structure.y);
      structurePressure = Math.max(structurePressure, clamp(1 - d / 14, 0, 1));
    }
  }
  const memberSet = new Set(prepared.memberIds);
  let nearestAlly = Infinity;
  for (const champ of prepared.members) {
    for (const ally of alive) {
      if (ally.team !== team || memberSet.has(ally.id)) continue;
      const d = Math.hypot(champ.x - ally.x, champ.y - ally.y);
      if (d < nearestAlly) nearestAlly = d;
    }
  }
  const isolation = Number.isFinite(nearestAlly) ? clamp((nearestAlly - 6) / 10, 0, 1) : 1;
  let jobBias = 0;
  for (const champ of prepared.members) {
    const bias = JOB_SPLIT_BIAS[champ.job] ?? 0.1;
    if (bias > jobBias) jobBias = bias;
  }
  const hasPushContext = structurePressure > 0.08 || jobBias >= 0.5;
  if (!hasPushContext) return 0;
  const factor =
    0.6 * structurePressure +
    0.8 * isolation +
    1.1 * jobBias +
    1.4 * structurePressure * jobBias +
    0.4;
  return quiet * cfg.splitPushWeight * factor;
}

function classifyReason(prepared: PreparedCandidate, splitBonus: number): CameraFocusReason {
  const active = prepared.events.filter((e) => e.weight > 1e-9);
  if (active.some((e) => e.kind === "nexus_destroyed" || e.kind === "nexus_exposed")) {
    return "nexus";
  }
  if (active.some((e) => e.multikill)) return "multikill";
  if (active.some((e) => e.kind === "tower_destroyed" || e.kind === "objective_killed")) return "objective";
  if (active.some((e) => e.kind === "kill")) return "kill";
  if (prepared.objective) return "objective";
  if (active.some((e) => e.kind === "attack_structure")) return "objective";
  if (prepared.mixed) return "fight";
  if (splitBonus > 0.75) return "split_push";
  if (prepared.members.length >= 2) return "cluster";
  return "idle";
}

function compareEvaluated(a: EvaluatedCandidate, b: EvaluatedCandidate): number {
  if (Math.abs(a.score - b.score) > EPS) return b.score - a.score;
  if (Math.abs(a.eventHeat - b.eventHeat) > EPS) return b.eventHeat - a.eventHeat;
  if (a.members.length !== b.members.length) return b.members.length - a.members.length;
  return compareStrings(a.key, b.key);
}

function lastCutTimeOf(prev: CameraState): number {
  return Number.isFinite(prev.lastCutTime) ? prev.lastCutTime : -Infinity;
}

function lastCutEventTimeOf(prev: CameraState): number {
  return Number.isFinite(prev.lastCutEventTime) ? prev.lastCutEventTime : -Infinity;
}

function stepResolved(
  prev: CameraState | null,
  input: CameraInput,
  cfg: CameraPolicyConfig,
  mode: MobaCameraMode,
): CameraState {
  const sight = cfg.team ? teamSight(input.frame, cfg.team) : null;
  // From here on an enemy the team does not see is not on the map at all.
  const frame = sight
    ? { ...input.frame, champions: input.frame.champions.filter((c) => c.team === cfg.team || sight.enemies.has(c.id)) }
    : input.frame;
  const time = finiteNum(input.time) ?? frame.t;
  const dt = prev ? time - prev.time : 0;
  const champions = frame.champions ?? [];
  const structures = frame.structures ?? [];

  const champById = new Map<string, MobaChampionFrame>();
  for (const c of champions) champById.set(c.id, c);
  const structureById = new Map<string, MobaStructureFrame>();
  for (const s of structures) structureById.set(s.id, s);

  const actionEvents = normalizeActionEvents(
    frame,
    time,
    input.events ?? [],
    cfg,
    champById,
    structureById,
    sight,
  );
  const heatByChampion = new Map<string, number>();
  for (const ev of actionEvents) {
    if (ev.weight <= EPS) continue;
    for (const id of ev.ids) {
      heatByChampion.set(id, (heatByChampion.get(id) ?? 0) + ev.weight);
    }
  }

  const tracks = computeTracking(prev, frame, time, cfg);
  const alive = champions
    .filter((c) => c.alive)
    .slice()
    .sort((a, b) => compareStrings(a.id, b.id));
  const aliveById = new Map<string, MobaChampionFrame>();
  for (const c of alive) aliveById.set(c.id, c);

  const { components } = buildComponents(alive, cfg.clusterLinkRadius);
  const candidateMap = new Map<string, RawCandidate>();
  const ensureCandidate = (key: string, memberIds: string[]): RawCandidate => {
    let candidate = candidateMap.get(key);
    if (!candidate) {
      candidate = { key, memberIds, events: [] };
      candidateMap.set(key, candidate);
    }
    return candidate;
  };
  for (const comp of components) {
    ensureCandidate(`cluster:${comp.ids.join(",")}`, comp.ids);
  }

  const eventCandidateKey = new Map<string, string>();
  for (const ev of actionEvents) {
    const attached: Component[] = [];
    for (const comp of components) {
      let near = false;
      for (const member of comp.members) {
        if (Math.hypot(member.x - ev.x, member.y - ev.y) <= cfg.eventAttachRadius + EPS) {
          near = true;
          break;
        }
      }
      if (near) attached.push(comp);
    }
    let candidate: RawCandidate;
    if (attached.length > 0) {
      const ids: string[] = [];
      for (const comp of attached) ids.push(...comp.ids);
      ids.sort(compareStrings);
      candidate = ensureCandidate(`cluster:${ids.join(",")}`, ids);
    } else {
      candidate = ensureCandidate(`objective:${locKey(ev.x, ev.y)}`, []);
    }
    candidate.events.push(ev);
    eventCandidateKey.set(ev.key, candidate.key);
  }
  if (candidateMap.size === 0) {
    candidateMap.set("idle:center", { key: "idle:center", memberIds: [], events: [] });
  }

  const contested = (frame.camps ?? []).filter(
    (c) => c.kind === "objective" && c.alive && c.hp < c.maxHp && (!sight || pointVisible(sight.sources, c.x, c.y)),
  );
  const rawCandidates = [...candidateMap.values()].sort((a, b) => compareStrings(a.key, b.key));
  const prepared = rawCandidates.map((raw) =>
    prepareCandidate(raw, mode, cfg, aliveById, heatByChampion, tracks, contested),
  );
  let maxActionHeat = 0;
  for (const p of prepared) maxActionHeat = Math.max(maxActionHeat, p.actionHeat);
  const quiet =
    maxActionHeat <= EPS
      ? 1
      : clamp(1 - maxActionHeat / Math.max(1e-6, cfg.quietThreshold), 0, 1);

  const evaluated: EvaluatedCandidate[] = prepared.map((p) => {
    const bonus = splitPushBonus(p, alive, frame, quiet, cfg);
    const baseScore =
      p.members.length * 0.8 +
      (p.mixed ? 2.2 : 0) +
      (p.objective ? 2.2 : 0) +
      p.engagement +
      p.lowHpBonus +
      p.eventHeat;
    return {
      ...p,
      splitBonus: bonus,
      score: baseScore + bonus,
      reason: classifyReason(p, bonus),
    };
  });
  evaluated.sort(compareEvaluated);

  const championsByIdAll = champById;
  const freshMajor = actionEvents
    .filter((ev) => {
      if (ev.majorPriority <= 0) return false;
      if (ev.time < time - cfg.cutFreshness - EPS) return false;
      if (ev.time > time + cfg.cutLead + EPS) return false;
      if (prev) {
        if (ev.key === prev.lastCutEventKey) return false;
        if (ev.time < lastCutEventTimeOf(prev) - EPS) return false;
      }
      return true;
    })
    .slice()
    .sort(
      (a, b) =>
        b.majorPriority - a.majorPriority ||
        b.time - a.time ||
        b.seq - a.seq ||
        compareStrings(a.key, b.key),
    );
  const topMajor = freshMajor[0] ?? null;
  const evalByKey = new Map<string, EvaluatedCandidate>();
  for (const ev of evaluated) evalByKey.set(ev.key, ev);
  const best = evaluated[0];
  const majorCandidate =
    topMajor !== null
      ? evalByKey.get(eventCandidateKey.get(topMajor.key) ?? "")
      : undefined;

  let selected: EvaluatedCandidate = best ?? {
    key: "idle:center",
    memberIds: [],
    members: [],
    events: [],
    targetX: cfg.mapWidth / 2,
    targetY: cfg.mapHeight / 2,
    targetZoom: mode === "full" ? 1 : cfg.zoomMin,
    eventHeat: 0,
    engagement: 0,
    actionHeat: 0,
    mixed: false,
    lowHpBonus: 0,
    objective: null,
    score: 0,
    splitBonus: 0,
    reason: "idle",
  };
  let cut = false;
  let heldKey: string | null = null;
  if (prev !== null) {
    const cooldownReady = time - lastCutTimeOf(prev) >= cfg.cutCooldown - EPS;
    if (cooldownReady && majorCandidate) {
      selected = majorCandidate;
      cut = true;
    } else {
      let held = evalByKey.get(prev.focusKey);
      if (held) heldKey = held.key;
      // When a cluster gains/loses a member, its key changes. Match the held
      // focus to the candidate with the largest member overlap so the director
      // keeps tracking the same scene instead of hopping between lanes.
      if (!held && prev.focusMembers.length > 0) {
        const prevMembers = new Set(prev.focusMembers);
        let bestOverlap = 0;
        let matched: EvaluatedCandidate | undefined;
        for (const candidate of evaluated) {
          if (candidate.key === prev.focusKey) continue;
          let overlap = 0;
          for (const id of candidate.memberIds) {
            if (prevMembers.has(id)) overlap++;
          }
          if (overlap <= 0) continue;
          if (
            overlap > bestOverlap ||
            (overlap === bestOverlap && matched !== undefined && compareEvaluated(candidate, matched) < 0)
          ) {
            bestOverlap = overlap;
            matched = candidate;
          }
        }
        if (matched) {
          held = matched;
          heldKey = matched.key;
        }
      }
      if (held && best && held.key !== best.key) {
        const margin = Math.max(cfg.switchMargin, Math.abs(held.score) * cfg.switchRatio);
        const urgentBetter = best.score >= held.score + cfg.urgentSwitchMargin;
        const canLeaveDwell = prev.dwell + EPS >= cfg.minDwell || urgentBetter;
        if (!canLeaveDwell) selected = held;
        else if (best.score >= held.score + margin) selected = best;
        else selected = held;
      } else if (best) {
        selected = best;
      }
    }
  }

  let snap = false;
  if (prev !== null && !cut) {
    const modeChanged = prev.mode !== mode;
    const timeJump = !Number.isFinite(dt) || dt > cfg.maxSmoothDt + EPS || dt < -EPS;
    const prevTargetX = Number.isFinite(prev.targetX) ? prev.targetX : prev.x;
    const prevTargetY = Number.isFinite(prev.targetY) ? prev.targetY : prev.y;
    const targetJump =
      Math.hypot(selected.targetX - prevTargetX, selected.targetY - prevTargetY) >
      cfg.snapDistance + EPS;
    let memberTeleport = false;
    const prevTracks = prev.tracking;
    if (prevTracks) {
      for (const id of selected.memberIds) {
        const track = prevTracks[id];
        if (!track) continue;
        const current = championsByIdAll.get(id);
        if (!current || !track.alive || !current.alive || track.recall || current.recall) {
          continue;
        }
        if (Math.hypot(current.x - track.x, current.y - track.y) > cfg.teleportDistance + EPS) {
          memberTeleport = true;
          break;
        }
      }
    }
    snap = modeChanged || timeJump || targetJump || memberTeleport;
  }

  let x: number;
  let y: number;
  let zoom: number;
  let transition: CameraTransition;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (prev === null) {
    x = selected.targetX;
    y = selected.targetY;
    zoom = mode === "full" ? 1 : selected.targetZoom;
    transition = "init";
  } else if (cut) {
    x = selected.targetX;
    y = selected.targetY;
    zoom = mode === "full" ? 1 : selected.targetZoom;
    transition = "cut";
  } else if (snap) {
    x = selected.targetX;
    y = selected.targetY;
    zoom = mode === "full" ? 1 : selected.targetZoom;
    transition = "snap";
  } else if (safeDt <= 0) {
    const clamped = clampFocusTarget(prev.x, prev.y, prev.zoom, mode, cfg);
    x = clamped.x;
    y = clamped.y;
    zoom = mode === "full" ? 1 : prev.zoom;
    transition = "hold";
  } else {
    const dx = selected.targetX - prev.x;
    const dy = selected.targetY - prev.y;
    const dist = Math.hypot(dx, dy);
    let nx = prev.x;
    let ny = prev.y;
    if (dist > EPS) {
      const alpha = 1 - Math.exp(-safeDt / Math.max(1e-3, cfg.panTau));
      let step = dist * alpha;
      const maxStep = cfg.maxPanSpeed * safeDt;
      if (step > maxStep) step = maxStep;
      if (dist - step <= 1e-3) {
        nx = selected.targetX;
        ny = selected.targetY;
      } else {
        nx = prev.x + (dx / dist) * step;
        ny = prev.y + (dy / dist) * step;
      }
    } else {
      nx = selected.targetX;
      ny = selected.targetY;
    }

    let nz = prev.zoom;
    if (mode === "full") {
      nz = 1;
    } else if (Math.abs(selected.targetZoom - prev.zoom) <= 1e-4) {
      nz = selected.targetZoom;
    } else {
      const alphaZ = 1 - Math.exp(-safeDt / Math.max(1e-3, cfg.zoomTau));
      let zStep = (selected.targetZoom - prev.zoom) * alphaZ;
      const maxZStep = cfg.maxZoomRate * safeDt;
      if (Math.abs(zStep) > maxZStep) zStep = Math.sign(zStep) * maxZStep;
      if (Math.abs(selected.targetZoom - (prev.zoom + zStep)) <= 1e-3) {
        nz = selected.targetZoom;
      } else {
        nz = prev.zoom + zStep;
      }
      nz = clamp(nz, cfg.zoomMin, cfg.zoomMax);
    }

    const clamped = clampFocusTarget(nx, ny, nz, mode, cfg);
    x = clamped.x;
    y = clamped.y;
    zoom = nz;
    const moved =
      Math.hypot(x - prev.x, y - prev.y) > 1e-4 || Math.abs(zoom - prev.zoom) > 1e-4;
    transition = moved ? "pan" : "hold";
  }

  const continues =
    prev !== null &&
    !cut &&
    (selected.key === prev.focusKey || (heldKey !== null && selected.key === heldKey));
  const nextDwell = prev && continues ? prev.dwell + Math.max(0, Number.isFinite(dt) ? dt : 0) : 0;

  let lastCutTime = prev ? lastCutTimeOf(prev) : -Infinity;
  let lastCutEventKey = prev ? prev.lastCutEventKey : null;
  let lastCutEventTime = prev ? lastCutEventTimeOf(prev) : -Infinity;
  if (prev === null) {
    if (topMajor) {
      lastCutEventKey = topMajor.key;
      lastCutEventTime = topMajor.time;
    }
  } else if (cut && topMajor) {
    lastCutTime = time;
    lastCutEventKey = topMajor.key;
    lastCutEventTime = topMajor.time;
  }

  const sinceCut = Number.isFinite(lastCutTime) ? Math.max(0, time - lastCutTime) : null;
  const urgent = cut || snap;
  const tracking: Record<string, CameraTrack> = {};
  for (const c of champions.slice().sort((a, b) => compareStrings(a.id, b.id))) {
    const track = tracks[c.id];
    if (track) tracking[c.id] = { ...track };
  }

  return {
    mode,
    x,
    y,
    zoom,
    targetX: selected.targetX,
    targetY: selected.targetY,
    targetZoom: selected.targetZoom,
    focusKey: selected.key,
    focusMembers: selected.memberIds.slice(),
    objective: selected.objective?.archetype ?? null,
    reason: selected.reason,
    score: selected.score,
    cut,
    snap,
    urgent,
    transition,
    dwell: nextDwell,
    sinceCut,
    time,
    tick: frame.tick,
    lastCutTime,
    lastCutEventKey,
    lastCutEventTime,
    tracking,
  };
}

/**
 * Advance the deterministic camera state by one step.
 *
 * Pass `null` for the first step: the camera initializes directly on the best
 * focus target (`transition: "init"`). Subsequent calls are pure and merge
 * `config` over DEFAULT_CAMERA_POLICY.
 *
 * Mode resolution: input.mode -> config.mode -> prev.mode -> default ("action").
 */
export function stepCamera(
  prev: CameraState | null,
  input: CameraInput,
  config?: Partial<CameraPolicyConfig>,
): CameraState {
  const cfg = resolveConfig(config);
  const mode: MobaCameraMode =
    input.mode ?? config?.mode ?? prev?.mode ?? cfg.mode;
  return stepResolved(prev, input, cfg, mode);
}

/**
 * Deterministically precompute one CameraState per frame for replay/scrubbing.
 *
 * The event list is indexed with a moving window so the work stays linear in
 * frames × events-in-window; each frame receives the same context as a live
 * `stepCamera` call (including `multikillWindow` of kill history for cuts).
 */
export function computeCameraPath(
  frames: readonly MobaFrame[],
  events: readonly MobaEvent[],
  config?: Partial<CameraPolicyConfig>,
): CameraState[] {
  if (frames.length === 0) return [];
  const cfg = resolveConfig(config);
  const mode: MobaCameraMode = config?.mode ?? cfg.mode;
  const sortedEvents = events
    .slice()
    .sort((a, b) => (finiteNum(a.t) ?? 0) - (finiteNum(b.t) ?? 0));
  const pastContext = Math.max(cfg.lookBack, cfg.cutFreshness, cfg.multikillWindow) + 0.05;
  const futureContext = Math.max(cfg.lookAhead, cfg.cutLead) + 0.05;

  const out: CameraState[] = [];
  let prev: CameraState | null = null;
  let lo = 0;
  let hi = 0;
  let lastFrameT = -Infinity;
  for (const frame of frames) {
    const t = frame.t;
    if (t < lastFrameT) {
      // Out-of-order frames (seek backwards): reset the window pointers.
      lo = 0;
      hi = 0;
    }
    lastFrameT = t;
    while (lo < sortedEvents.length && (finiteNum(sortedEvents[lo]?.t) ?? 0) < t - pastContext) {
      lo++;
    }
    if (hi < lo) hi = lo;
    while (
      hi < sortedEvents.length &&
      (finiteNum(sortedEvents[hi]?.t) ?? 0) <= t + futureContext
    ) {
      hi++;
    }
    const window = sortedEvents.slice(lo, hi);
    const next = stepResolved(prev, { frame, events: window, time: t, mode }, cfg, mode);
    out.push(next);
    prev = next;
  }
  return out;
}

/**
 * World-space viewport of a camera state. Action mode returns the 16:9 visible
 * world rectangle; full-map mode always returns the whole map.
 */
export function cameraViewRect(
  state: Pick<CameraState, "mode" | "x" | "y" | "zoom">,
  config?: Partial<CameraPolicyConfig>,
): CameraViewRect {
  const cfg = resolveConfig(config);
  if (state.mode === "full") {
    return { x: 0, y: 0, width: cfg.mapWidth, height: cfg.mapHeight };
  }
  const width = cfg.mapWidth / state.zoom;
  const height = width / cfg.aspect;
  return {
    x: state.x - width / 2,
    y: state.y - height / 2,
    width,
    height,
  };
}
