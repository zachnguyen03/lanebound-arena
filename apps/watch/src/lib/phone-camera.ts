import type { MatchViewState } from "./types";

const TILE_W = 44;
const TILE_H = 32;

/** Fight centroid in terrain px (tile centres). */
export function fightCentroidTerrain(state: MatchViewState): { x: number; y: number } {
  const alive = Object.values(state.units).filter((u) => u.alive);
  if (alive.length === 0) return { x: 12 * TILE_W, y: 8 * TILE_H };
  let sx = 0;
  let sy = 0;
  for (const u of alive) {
    sx += u.x * TILE_W;
    sy += u.y * TILE_H;
  }
  return { x: sx / alive.length, y: sy / alive.length };
}

/**
 * Top-left of the visible map window in canvas px (integer), Follow mode @ 2 pt/px.
 */
export function followCameraOffset(
  state: MatchViewState,
  viewW: number,
  viewH: number,
  playScale: number,
  arenaW: number,
  arenaH: number,
): { x: number; y: number } {
  const c = fightCentroidTerrain(state);
  const cx = c.x * playScale;
  const cy = c.y * playScale;
  let x = Math.round(cx - viewW / 2);
  let y = Math.round(cy - viewH / 2);
  x = Math.max(0, Math.min(arenaW - viewW, x));
  y = Math.max(0, Math.min(arenaH - viewH, y));
  return { x, y };
}