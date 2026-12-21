/**
 * MOBA Exhibition — deterministic vision model for fog of war.
 *
 * Vision is a pure function of the current state: allied champions, minions,
 * living structures and wards each contribute a circular vision source.
 * Nothing is cached across ticks, so checkpoints and replays stay exact.
 * (Brush/LOS occlusion is not modeled yet; radii are the current contract.)
 */
import type {
  MobaChampion,
  MobaFrame,
  MobaState,
  MobaTeam,
  MobaWard,
} from "./types.js";

export type VisionSourceKind = "champion" | "minion" | "structure" | "ward";

export interface VisionSource {
  id: string;
  kind: VisionSourceKind;
  team: MobaTeam;
  x: number;
  y: number;
  radius: number;
}

function wardRadius(kind: MobaWard["kind"], rules: MobaState["rules"]): number {
  return kind === "control" ? rules.controlWardVision : rules.stealthWardVision;
}

/** All vision sources a team currently owns. Deterministic id order. */
export function visionSources(state: MobaState, team: MobaTeam): VisionSource[] {
  const out: VisionSource[] = [];
  for (const c of state.champions) {
    if (!c.alive || c.team !== team) continue;
    out.push({ id: c.id, kind: "champion", team, x: c.x, y: c.y, radius: state.rules.championVision });
  }
  for (const m of state.minions) {
    if (!m.alive || m.team !== team) continue;
    out.push({ id: m.id, kind: "minion", team, x: m.x, y: m.y, radius: state.rules.minionVision });
  }
  for (const s of state.structures) {
    if (!s.alive || s.team !== team) continue;
    out.push({
      id: s.id,
      kind: "structure",
      team,
      x: s.x,
      y: s.y,
      radius: s.structureKind === "nexus" ? state.rules.structureVision + 3 : state.rules.structureVision,
    });
  }
  for (const w of state.wards ?? []) {
    if (!w.alive || w.team !== team) continue;
    out.push({ id: w.id, kind: "ward", team, x: w.x, y: w.y, radius: wardRadius(w.kind, state.rules) });
  }
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

export function pointVisible(sources: readonly VisionSource[], x: number, y: number): boolean {
  for (const s of sources) {
    const dx = x - s.x;
    const dy = y - s.y;
    if (dx * dx + dy * dy <= s.radius * s.radius) return true;
  }
  return false;
}

export function isPointVisible(state: MobaState, team: MobaTeam, x: number, y: number): boolean {
  return pointVisible(visionSources(state, team), x, y);
}

/** Champions are always visible to their own team; enemies need vision. */
export function isChampionVisibleTo(state: MobaState, team: MobaTeam, champ: MobaChampion): boolean {
  if (champ.team === team) return true;
  if (!champ.alive) return false;
  return isPointVisible(state, team, champ.x, champ.y);
}

/** Living enemy champions the team can currently see, in stable id order. */
export function visibleEnemyChampions(state: MobaState, team: MobaTeam): MobaChampion[] {
  const sources = visionSources(state, team);
  return state.champions
    .filter((c) => c.alive && c.team !== team && pointVisible(sources, c.x, c.y))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Enemy wards: control wards are always visible, stealth wards require vision
 * at their position (a nearby control ward contributes its larger radius).
 */
export function isWardVisibleTo(state: MobaState, team: MobaTeam, ward: MobaWard): boolean {
  if (!ward.alive) return false;
  if (ward.team === team) return true;
  if (ward.kind === "control") return true;
  return isPointVisible(state, team, ward.x, ward.y);
}

export function visibleEnemyWards(state: MobaState, team: MobaTeam): MobaWard[] {
  const sources = visionSources(state, team);
  return (state.wards ?? [])
    .filter((w) => w.alive && w.team !== team && (w.kind === "control" || pointVisible(sources, w.x, w.y)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Frame-based helpers for the renderer/minimap (no access to full MobaState).
// ---------------------------------------------------------------------------

export function frameVisionSources(frame: MobaFrame, team: MobaTeam, rules?: Partial<MobaState["rules"]>): VisionSource[] {
  const championVision = rules?.championVision ?? 9;
  const minionVision = rules?.minionVision ?? 5;
  const structureVision = rules?.structureVision ?? 7;
  const stealthWardVision = rules?.stealthWardVision ?? 8.5;
  const controlWardVision = rules?.controlWardVision ?? 10.5;
  const out: VisionSource[] = [];
  for (const c of frame.champions) {
    if (!c.alive || c.team !== team) continue;
    out.push({ id: c.id, kind: "champion", team, x: c.x, y: c.y, radius: championVision });
  }
  for (const m of frame.minions) {
    if (m.team !== team) continue;
    out.push({ id: m.id, kind: "minion", team, x: m.x, y: m.y, radius: minionVision });
  }
  for (const s of frame.structures) {
    if (!s.alive || s.team !== team) continue;
    out.push({
      id: s.id,
      kind: "structure",
      team,
      x: s.x,
      y: s.y,
      radius: s.kind === "nexus" ? structureVision + 3 : structureVision,
    });
  }
  for (const w of frame.wards ?? []) {
    if (w.team !== team) continue;
    out.push({
      id: w.id,
      kind: "ward",
      team,
      x: w.x,
      y: w.y,
      radius: w.kind === "control" ? controlWardVision : stealthWardVision,
    });
  }
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

export function isFramePointVisible(frame: MobaFrame, team: MobaTeam, x: number, y: number): boolean {
  return pointVisible(frameVisionSources(frame, team), x, y);
}

/** Visibility of an arbitrary frame unit for a team (own team always visible). */
export function isFrameUnitVisible(
  frame: MobaFrame,
  team: MobaTeam,
  unitTeam: MobaTeam,
  x: number,
  y: number,
): boolean {
  if (unitTeam === team) return true;
  return isFramePointVisible(frame, team, x, y);
}

/** Stealth enemy wards are hidden unless a friendly source sees their position. */
export function isFrameWardVisible(frame: MobaFrame, team: MobaTeam, ward: NonNullable<MobaFrame["wards"]>[number]): boolean {
  if (ward.team === team) return true;
  if (ward.kind === "control") return true;
  return isFramePointVisible(frame, team, ward.x, ward.y);
}
