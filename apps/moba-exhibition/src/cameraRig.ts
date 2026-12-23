import { closestLanePoint, NEXUS_POS as NEXUS } from "@sim/moba/index";
import type { CampArchetype, Lane, MobaEvent, MobaFrame, MobaStructureFrame, MobaTeam } from "@sim/moba/index";
import {
  computeCameraPath,
  DEFAULT_CAMERA_POLICY,
  type CameraFocusReason,
  type CameraState,
} from "./cameraPolicy";

/**
 * Adapter between the pure deterministic `cameraPolicy` module (world units,
 * one CameraState per replay frame) and the presentation layer:
 *  - interpolates camera state at arbitrary replay time in design-px space
 *  - derives compact, human-readable HUD cues from CameraState.reason/zone
 *  - snapshots the camera rig once per match result for scrubbing + minimap.
 */
/**
 * The map is seen from an angle: design space is 16:9 for the square world, so the ground is
 * foreshortened and upright art is not. The sim knows nothing of this.
 */
export const CAMERA_DESIGN = 960;
export const CAMERA_DESIGN_H = 540;
/** Design px per world unit of ground: across, and down the screen. */
export const CAMERA_PX = CAMERA_DESIGN / DEFAULT_CAMERA_POLICY.mapWidth;
export const GROUND_SQUASH = CAMERA_DESIGN_H / CAMERA_DESIGN;
export const CAMERA_PY = CAMERA_PX * GROUND_SQUASH;
/** Design px per unit of upright art (units, structures, trees, bars): between the two ground scales. */
export const ART_PX = CAMERA_PX * 0.75;
/** World units of ground that one art unit covers across, and hides to the north by its height. */
export const ART_WIDE = ART_PX / CAMERA_PX;
export const ART_RISE = ART_PX / CAMERA_PY;

/**
 * What the overlay covers of its 1920 x 1080 design: the top bar, the player table and each portrait
 * column. The camera frames the action in what is left.
 */
export const HUD_INSETS = { width: 1920, height: 1080, top: 64, table: 203, side: 110 };

/** World point on the ground to design px, and back. */
export const toDesign = (x: number, y: number): { x: number; y: number } => ({ x: x * CAMERA_PX, y: y * CAMERA_PY });
export const toWorld = (x: number, y: number): { x: number; y: number } => ({ x: x / CAMERA_PX, y: y / CAMERA_PY });
/** The angle on screen of a direction on the ground. */
export const screenAngle = (dx: number, dy: number): number => Math.atan2(dy * CAMERA_PY, dx * CAMERA_PX);
/** How long a step on the ground looks, in art units. */
export const artLength = (dx: number, dy: number): number => Math.hypot(dx / ART_WIDE, dy / ART_RISE);

export type DirectorCueKind =
  | "idle"
  | "lane"
  | "rotation"
  | "fight"
  | "kill"
  | "push"
  | "split"
  | "objective"
  | "nexus";

export interface DirectorCue {
  kind: DirectorCueKind;
  headline: string;
  label: string;
  zone: string;
  lane: Lane | null;
  zoom: number;
  reason: CameraFocusReason;
  cut: boolean;
  urgent: boolean;
  focusKey: string;
}

/** What the rig reads back from a CameraState; the rest only steers the path computation. */
export type CameraShot = Pick<CameraState, "x" | "y" | "zoom" | "cut" | "urgent" | "transition">;

export interface CameraRig {
  frames: readonly MobaFrame[];
  states: CameraShot[];
  cues: DirectorCue[];
  duration: number;
}

/** Camera center + zoom in design-pixel space (960×540 map, 16:9 viewport). */
export interface CameraView {
  x: number;
  y: number;
  zoom: number;
}

export const bossTitle = (archetype: CampArchetype): string => (archetype === "serpent" ? "TIDE SERPENT" : "ABYSSAL LEVIATHAN");

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function zoneAtWorld(wx: number, wy: number): { zone: string; lane: Lane | null } {
  if (Math.hypot(wx - NEXUS.blue.x, wy - NEXUS.blue.y) <= 9.0) return { zone: "BLUE BASE", lane: null };
  if (Math.hypot(wx - NEXUS.red.x, wy - NEXUS.red.y) <= 9.0) return { zone: "RED BASE", lane: null };
  const near = closestLanePoint(wx, wy);
  if (near.dist > 7.2) return { zone: "RIVER", lane: null };
  return { zone: near.lane.toUpperCase(), lane: near.lane };
}

function focusMemberCount(state: CameraState): number {
  const fm = (state as { focusMembers?: unknown }).focusMembers;
  return Array.isArray(fm) ? fm.length : 0;
}

function nearestAliveStructure(
  frame: MobaFrame | null,
  wx: number,
  wy: number,
  maxDist = 9,
): MobaStructureFrame | null {
  if (!frame) return null;
  let best: MobaStructureFrame | null = null;
  let bestD = maxDist;
  for (const s of frame.structures) {
    if (!s.alive) continue;
    const d = Math.hypot(s.x - wx, s.y - wy);
    if (d <= bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

function cueFromState(state: CameraState, frame: MobaFrame | null): DirectorCue {
  const z = zoneAtWorld(state.targetX, state.targetY);
  const near = nearestAliveStructure(frame, state.targetX, state.targetY);
  const members = focusMemberCount(state);
  const nexusOpen = near?.kind === "nexus" && (near.exposed || !!frame?.suddenDeath);
  const pushHeadline = (base: string, fallbackKind: DirectorCueKind): { kind: DirectorCueKind; headline: string } => {
    if (nexusOpen) return { kind: "nexus", headline: "NEXUS SIEGE" };
    if (near?.kind === "tower") return { kind: "push", headline: "TOWER PUSH" };
    return { kind: fallbackKind, headline: base };
  };
  if (state.reason === "idle") {
    if (state.focusKey === "idle:center") {
      return {
        kind: "idle",
        headline: "DIRECTED",
        label: "DIRECTED",
        zone: "MAP",
        lane: null,
        zoom: state.zoom,
        reason: state.reason,
        cut: state.cut,
        urgent: state.urgent,
        focusKey: state.focusKey,
      };
    }
    const grouped = members >= 2;
    const headline = grouped ? "ROTATION" : "LANE";
    return {
      kind: grouped ? "rotation" : "lane",
      headline,
      label: `${headline} · ${z.zone}`,
      zone: z.zone,
      lane: z.lane,
      zoom: state.zoom,
      reason: state.reason,
      cut: state.cut,
      urgent: state.urgent,
      focusKey: state.focusKey,
    };
  }
  let kind: DirectorCueKind;
  let headline: string;
  switch (state.reason) {
    case "nexus":
      kind = "nexus";
      headline = "NEXUS PRESSURE";
      break;
    case "multikill":
      kind = "kill";
      headline = "MULTIKILL";
      break;
    case "objective": {
      if (state.objective) {
        kind = "objective";
        headline = "OBJECTIVE";
      } else if (near?.kind === "nexus") {
        kind = "nexus";
        headline = "NEXUS PRESSURE";
      } else if (near?.kind === "tower") {
        kind = "push";
        headline = "TOWER PUSH";
      } else {
        kind = "objective";
        headline = "OBJECTIVE";
      }
      break;
    }
    case "kill":
      kind = "kill";
      headline = "KILL";
      break;
    case "fight":
      kind = "fight";
      headline = members >= 4 ? "TEAMFIGHT" : "SKIRMISH";
      break;
    case "split_push": {
      const mapped = pushHeadline("SPLIT PUSH", "split");
      kind = mapped.kind;
      headline = mapped.headline;
      break;
    }
    case "cluster":
      if (nexusOpen) {
        kind = "nexus";
        headline = "NEXUS PRESSURE";
      } else {
        kind = "rotation";
        headline = "ROTATION";
      }
      break;
    default:
      kind = "objective";
      headline = "PRESSURE";
      break;
  }
  return {
    kind,
    headline,
    label: `${headline} · ${state.reason === "objective" && state.objective ? bossTitle(state.objective) : z.zone}`,
    zone: z.zone,
    lane: z.lane,
    zoom: state.zoom,
    reason: state.reason,
    cut: state.cut,
    urgent: state.urgent,
    focusKey: state.focusKey,
  };
}

/** Build the deterministic directed-camera rig for a replay track (reuses the pure policy module). */
export function buildCameraRig(frames: readonly MobaFrame[], events: readonly MobaEvent[], team: MobaTeam | null = null): CameraRig {
  if (frames.length === 0) {
    return { frames: [], states: [], cues: [], duration: 0 };
  }
  // Under fog, groups lose and regain enemies as sight comes and goes: a slower pan rides that out.
  const { width, height, top, table, side } = HUD_INSETS;
  const insets = { top: top / height, bottom: table / height, side: side / width };
  const states = computeCameraPath(frames, events, team ? { insets, team, panTau: 0.9 } : { insets });
  const cues = states.map((state, i) => cueFromState(state, frames[i] ?? null));
  return {
    frames,
    states,
    cues,
    duration: frames[frames.length - 1]?.t ?? 0,
  };
}

function frameIndexAtTime(frames: readonly MobaFrame[], t: number): number {
  if (frames.length === 0) return 0;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (frames[mid]!.t <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function viewOfState(state: CameraShot): CameraView {
  return { ...toDesign(state.x, state.y), zoom: state.zoom };
}

function fallbackView(): CameraView {
  return {
    x: CAMERA_DESIGN / 2,
    y: CAMERA_DESIGN_H / 2,
    zoom: DEFAULT_CAMERA_POLICY.zoomMin,
  };
}

/**
 * Camera framing at an arbitrary replay time (design px), linearly interpolating
 * between 10 Hz replay frames. Cut/snap states hold the previous framing until the
 * exact frame boundary, then step instantly (broadcast cut) instead of smearing it.
 */
export function cameraRigViewAt(rig: CameraRig | null | undefined, t: number, table = true): CameraView {
  const view = framedViewAt(rig, t);
  if (table) return view;
  // The path leaves room for the table. Without it the view moves back up, by no more than the room
  // left above the bottom of the map: at that edge moving up could lose what is there.
  const half = CAMERA_DESIGN_H / view.zoom / 2;
  const shift = (HUD_INSETS.table / HUD_INSETS.height) * half;
  return { ...view, y: Math.max(half, view.y - Math.min(shift, CAMERA_DESIGN_H - half - view.y)) };
}

function framedViewAt(rig: CameraRig | null | undefined, t: number): CameraView {
  if (!rig || rig.frames.length === 0 || rig.states.length === 0) return fallbackView();
  const idx = frameIndexAtTime(rig.frames, t);
  const a = rig.states[Math.min(idx, rig.states.length - 1)]!;
  const b = rig.states[idx + 1];
  const nextFrame = rig.frames[idx + 1];
  if (!b || !nextFrame) return viewOfState(a);
  // Hard transitions apply at the boundary frame; keep the current shot until then.
  if (b.urgent || b.cut || b.transition === "cut" || b.transition === "snap") return viewOfState(a);
  const curFrame = rig.frames[idx]!;
  const span = nextFrame.t - curFrame.t;
  const alpha = span > 1e-6 ? clamp01((t - curFrame.t) / span) : 1;
  return {
    x: (a.x + (b.x - a.x) * alpha) * CAMERA_PX,
    y: (a.y + (b.y - a.y) * alpha) * CAMERA_PY,
    zoom: a.zoom + (b.zoom - a.zoom) * alpha,
  };
}

/** Latest director cue for the HUD (one per replay frame). */
export function cameraRigCueAt(rig: CameraRig | null | undefined, t: number): DirectorCue | null {
  if (!rig || rig.cues.length === 0 || rig.frames.length === 0) return null;
  const idx = frameIndexAtTime(rig.frames, t);
  return rig.cues[Math.min(idx, rig.cues.length - 1)] ?? rig.cues[rig.cues.length - 1] ?? null;
}
